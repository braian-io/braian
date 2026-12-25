use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use deadpool_postgres::{Manager, Pool};
use tokio::sync::RwLock;
use tokio_postgres::NoTls;

use crate::error::Error;
use crate::gauge::{self, Gauge};
use crate::ids::{CatalogId, MASTER_CATALOG_ID};
use crate::pressure::{self, InteractiveGuard, InteractiveLoad, YieldLimits};
use crate::split::StorageForm;
use crate::types::CachedDefs;

use refinery::embed_migrations;
embed_migrations!("migrations");

tokio::task_local! {
    /// Catalog for the current request. Background tasks keep the store's own catalog.
    static REQUEST_CATALOG: CatalogId;
    /// JSON written onto `changes.origin` by the insert trigger. Empty means none.
    static REQUEST_ORIGIN: String;
}

pub(crate) fn request_catalog() -> Option<CatalogId> {
    REQUEST_CATALOG.try_with(|id| *id).ok()
}

pub(crate) async fn scope_catalog<F>(catalog: CatalogId, future: F) -> F::Output
where
    F: std::future::Future,
{
    REQUEST_CATALOG.scope(catalog, future).await
}

/// Latest definition revision for the catalog bound to this connection.
pub(crate) const LATEST_DEFINITION_REVISION: &str = "SELECT model_revision, definitions FROM definition_revisions WHERE catalog_id = braian_catalog() ORDER BY model_revision DESC LIMIT 1";
/// Same as [`LATEST_DEFINITION_REVISION`], locked for a definition write.
pub(crate) const LATEST_DEFINITION_REVISION_FOR_UPDATE: &str = "SELECT model_revision, definitions FROM definition_revisions WHERE catalog_id = braian_catalog() ORDER BY model_revision DESC LIMIT 1 FOR UPDATE";

/// Provenance for writes on this task. The change-log trigger copies it.
pub async fn scope_origin<F>(origin: String, future: F) -> F::Output
where
    F: std::future::Future,
{
    REQUEST_ORIGIN.scope(origin, future).await
}

/// Which connection pool a cloned [`Store`] checks out from.
///
/// Interactive reads and edits use [`DbLane::Interactive`]. Bulk import and
/// bulk jobs use [`DbLane::Bulk`], whose pool is capped so a large COPY cannot
/// take every connection. The indexer's interactive lane uses [`DbLane::Indexer`],
/// a small pool that a bulk fetch does not check out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DbLane {
    Interactive,
    Bulk,
    Indexer,
}

/// Pool sizes and the pause between bulk batches.
///
/// [`PoolConfig::from_env`] is what `braian` uses. Tests and the benches call
/// [`PoolConfig::default`] through [`Store::connect_config`], so a developer
/// shell cannot change their pool sizes by accident.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PoolConfig {
    pub interactive: usize,
    /// Connections for import, bulk jobs and the indexer's bulk lane.
    ///
    /// Eight matches the bench's default loader count without taking the
    /// interactive pool. `BRAIAN_POOL_BULK=12` is the quiet-host size for an
    /// import that should use more of the machine; the interactive gauge is
    /// what keeps that from sitting on a click.
    pub bulk: usize,
    /// Connections for the indexer's interactive lane.
    ///
    /// Two is enough for one object read plus the seq update, and it stays off
    /// [`Self::bulk`] so a cold 2 000-object fetch cannot queue an edit.
    /// `BRAIAN_INDEXER_POOL` overrides it.
    pub indexer: usize,
    /// Sleep after each idle bulk slice, on top of a scheduler yield.
    /// Zero still yields the task.
    pub bulk_yield: Duration,
    /// Added to the pause for each in-flight interactive request.
    pub bulk_yield_step: Duration,
    /// Upper bound on the pause while interactive requests are running.
    /// The import continues after this, so a click stream cannot park it.
    pub bulk_yield_max: Duration,
}

impl Default for PoolConfig {
    fn default() -> Self {
        Self {
            interactive: 24,
            bulk: 8,
            indexer: 2,
            bulk_yield: Duration::from_millis(1),
            bulk_yield_step: Duration::from_millis(4),
            bulk_yield_max: Duration::from_millis(25),
        }
    }
}

impl PoolConfig {
    pub fn from_env() -> Self {
        let defaults = Self::default();
        Self {
            interactive: positive_env("BRAIAN_POOL_INTERACTIVE", defaults.interactive),
            bulk: positive_env("BRAIAN_POOL_BULK", defaults.bulk),
            indexer: positive_env("BRAIAN_INDEXER_POOL", defaults.indexer),
            bulk_yield: duration_env("BRAIAN_BULK_YIELD_MS", defaults.bulk_yield),
            bulk_yield_step: duration_env("BRAIAN_BULK_YIELD_STEP_MS", defaults.bulk_yield_step),
            bulk_yield_max: duration_env("BRAIAN_BULK_YIELD_MAX_MS", defaults.bulk_yield_max),
        }
    }

    fn yield_limits(self) -> YieldLimits {
        YieldLimits {
            base: self.bulk_yield,
            step: self.bulk_yield_step,
            max_pause: self.bulk_yield_max,
        }
    }
}

fn positive_env(name: &str, default: usize) -> usize {
    std::env::var(name)
        .ok()
        .and_then(|value| value.parse().ok())
        .filter(|value: &usize| *value > 0)
        .unwrap_or(default)
}

fn duration_env(name: &str, default: Duration) -> Duration {
    match std::env::var(name) {
        Ok(value) => value
            .parse::<u64>()
            .map(Duration::from_millis)
            .unwrap_or(default),
        Err(_) => default,
    }
}

#[derive(Clone)]
pub struct Store {
    interactive: Pool,
    bulk: Pool,
    indexer: Pool,
    /// Opens the `LISTEN` session. Pools cannot hold that session.
    pub(crate) config: tokio_postgres::Config,
    lane: DbLane,
    yield_limits: YieldLimits,
    load: InteractiveLoad,
    /// Keeps the pressure publisher running until the last store clone is dropped.
    #[expect(dead_code)]
    gauge: Gauge,
    form: StorageForm,
    /// Catalog this clone reads and writes. Clones share the definition cache.
    pub(crate) catalog: CatalogId,
    definitions: Arc<RwLock<HashMap<CatalogId, Arc<CachedDefs>>>>,
}

/// One checked-out connection. Drop it to return the connection to the pool.
pub struct HeldConnection {
    _connection: deadpool_postgres::Object,
}

impl Store {
    pub async fn connect(database_url: &str) -> Result<Self, Error> {
        let config = parse_config(database_url)?;
        Self::connect_with(config, crate::STORAGE_FORM, PoolConfig::from_env()).await
    }

    pub async fn connect_form(database_url: &str, form: StorageForm) -> Result<Self, Error> {
        let config = parse_config(database_url)?;
        Self::connect_with(config, form, PoolConfig::from_env()).await
    }

    pub async fn connect_config(
        config: tokio_postgres::Config,
        form: StorageForm,
    ) -> Result<Self, Error> {
        Self::connect_with(config, form, PoolConfig::default()).await
    }

    pub async fn connect_with(
        config: tokio_postgres::Config,
        form: StorageForm,
        pools: PoolConfig,
    ) -> Result<Self, Error> {
        let migrate_with = config.clone();
        let (mut client, connection) = migrate_with.connect(NoTls).await?;
        let handle = tokio::spawn(async move {
            let _ = connection.await;
        });
        migrations::runner().run_async(&mut client).await?;
        // Startup reads definition_revisions through braian_catalog(). The SQL
        // function no longer falls back to a reserved id, so this process binds
        // the installation catalog explicitly before those reads.
        let catalog = MASTER_CATALOG_ID.as_uuid().to_string();
        client
            .execute(
                "SELECT set_config('braian.catalog', $1, false)",
                &[&catalog],
            )
            .await?;
        client
            .batch_execute("SELECT ensure_change_partitions(3)")
            .await?;
        // A dead worker's proposal lease must not survive this process starting.
        // A lease that is still in the future belongs to a live worker and stays.
        client
            .batch_execute(
                "UPDATE proposals
                 SET claimed_by = NULL, claimed_until = NULL
                 WHERE claimed_until IS NOT NULL AND claimed_until < now()",
            )
            .await?;
        crate::ops::backfill_attribute_parts(&mut client).await?;
        crate::view_repair::repair_link_and_catalog_views(&mut client).await?;
        drop(client);
        handle.abort();

        let load = InteractiveLoad::new();
        let gauge = gauge::start(config.clone(), load.clone());
        let interactive = Pool::builder(Manager::new(config.clone(), NoTls))
            .max_size(pools.interactive.max(1))
            .build()?;
        let indexer = Pool::builder(Manager::new(config.clone(), NoTls))
            .max_size(pools.indexer.max(1))
            .build()?;
        let bulk = Pool::builder(Manager::new(config.clone(), NoTls))
            .max_size(pools.bulk.max(1))
            .build()?;
        Ok(Self {
            interactive,
            indexer,
            bulk,
            config,
            lane: DbLane::Interactive,
            yield_limits: pools.yield_limits(),
            load,
            gauge,
            form,
            catalog: MASTER_CATALOG_ID,
            definitions: Arc::new(RwLock::new(HashMap::new())),
        })
    }

    /// Checks out a connection and scopes it to this store's catalog.
    ///
    /// Inserts that omit `catalog_id` take the value from `braian.catalog`.
    /// Pooled connections keep session state, so this runs on every checkout.
    pub(crate) async fn checkout(&self) -> Result<deadpool_postgres::Object, Error> {
        let client = self.pool().get().await?;
        self.bind_catalog(&client).await?;
        Ok(client)
    }

    /// The interactive pool, still scoped to this store's catalog.
    pub(crate) async fn checkout_interactive(&self) -> Result<deadpool_postgres::Object, Error> {
        let client = self.interactive_pool().get().await?;
        self.bind_catalog(&client).await?;
        Ok(client)
    }

    async fn bind_catalog(&self, client: &deadpool_postgres::Object) -> Result<(), Error> {
        let id = self.catalog_id().as_uuid().to_string();
        client
            .execute("SELECT set_config('braian.catalog', $1, false)", &[&id])
            .await?;
        let origin = REQUEST_ORIGIN
            .try_with(|value| value.clone())
            .unwrap_or_default();
        client
            .execute("SELECT set_config('braian.origin', $1, false)", &[&origin])
            .await?;
        Ok(())
    }

    /// Same store, checking out connections from the capped bulk pool.
    pub fn on_bulk(&self) -> Self {
        let mut store = self.clone();
        store.lane = DbLane::Bulk;
        store.catalog = self.catalog_id();
        store
    }

    /// Same store, checking out connections from the interactive pool.
    pub fn on_interactive(&self) -> Self {
        let mut store = self.clone();
        store.lane = DbLane::Interactive;
        store.catalog = self.catalog_id();
        store
    }

    /// Same store, checking out connections from the indexer's interactive pool.
    ///
    /// Bulk indexing stays on [`Self::on_bulk`]. The two lanes then do not wait
    /// on each other's Postgres connections.
    pub fn on_indexer(&self) -> Self {
        let mut store = self.clone();
        store.lane = DbLane::Indexer;
        store.catalog = self.catalog_id();
        store
    }

    pub fn lane(&self) -> DbLane {
        self.lane
    }

    /// Connections this lane may hold at once.
    pub fn pool_max(&self) -> usize {
        self.pool().status().max_size
    }

    /// Connections this lane can check out right now.
    pub fn pool_available(&self) -> usize {
        self.pool().status().available
    }

    /// Open connections on this lane, idle or checked out.
    pub fn pool_size(&self) -> usize {
        self.pool().status().size
    }

    /// Checks out one connection on this store's lane.
    pub async fn hold_connection(&self) -> Result<HeldConnection, Error> {
        let connection = self.checkout().await?;
        Ok(HeldConnection {
            _connection: connection,
        })
    }

    /// Counts one in-flight interactive read or write.
    ///
    /// The guard is held for the request. [`Self::on_bulk`] sees the same
    /// counter and pauses the next chunk while it is above zero.
    pub fn enter_interactive(&self) -> InteractiveGuard {
        self.load.enter()
    }

    /// How many interactive reads and writes are inside this process.
    pub fn interactive_inflight(&self) -> usize {
        self.load.inflight()
    }

    /// Interactive requests this process should yield for.
    ///
    /// The count is this process plus fresh rows other processes have
    /// published to `interactive_pressure`. A crashed process drops out
    /// after a few hundred milliseconds.
    pub fn interactive_pressure(&self) -> usize {
        self.load.total()
    }

    /// Rows to take from a remaining bulk slice.
    ///
    /// Interactive stores return `remaining`. Bulk stores shrink it while
    /// [`Self::interactive_pressure`] is above zero.
    pub(crate) fn bulk_take(&self, remaining: usize) -> usize {
        if remaining == 0 || self.lane != DbLane::Bulk {
            return remaining;
        }
        pressure::bulk_pace(self.load.total(), remaining, self.yield_limits)
            .chunk
            .min(remaining)
            .max(1)
    }

    /// Gives the scheduler a turn before the next bulk slice, then waits.
    ///
    /// Interactive stores return immediately. With interactive requests in
    /// flight, here or in another process, the wait grows and stops at
    /// [`PoolConfig::bulk_yield_max`], so the import continues. An idle bulk
    /// lane waits [`PoolConfig::bulk_yield`].
    pub async fn yield_between_bulk_batches(&self) {
        if self.lane != DbLane::Bulk {
            return;
        }
        pressure::pause_for_bulk(&self.load, self.yield_limits).await;
    }

    pub fn form(&self) -> StorageForm {
        self.form
    }

    /// Definitions for `catalog`, including a catalog other than the request.
    ///
    /// `with_catalog` does not change `braian.catalog()` while a request scope
    /// is active, so a peer's type key is loaded by catalog id.
    pub async fn definition_set_of(
        &self,
        catalog: CatalogId,
    ) -> Result<braian_model::DefinitionSet, Error> {
        if let Some(cached) = self.definitions.read().await.get(&catalog).cloned() {
            return Ok(cached.set.clone());
        }
        let client = self.checkout().await?;
        let id = catalog.as_uuid();
        let row = client
            .query_opt(
                "SELECT definitions FROM definition_revisions WHERE catalog_id = $1 ORDER BY model_revision DESC LIMIT 1",
                &[&id],
            )
            .await?;
        let Some(row) = row else {
            return Err(Error::NoDefinitions);
        };
        serde_json::from_value(row.get(0)).map_err(|error| Error::Definitions(error.to_string()))
    }

    pub(crate) async fn defs(&self) -> Result<Arc<CachedDefs>, Error> {
        if let Some(cached) = self
            .definitions
            .read()
            .await
            .get(&self.catalog_id())
            .cloned()
        {
            return Ok(cached);
        }
        self.refresh_defs().await
    }

    pub(crate) async fn refresh_defs(&self) -> Result<Arc<CachedDefs>, Error> {
        let client = self.checkout().await?;
        let row = client.query_opt(LATEST_DEFINITION_REVISION, &[]).await?;
        let Some(row) = row else {
            return Err(Error::NoDefinitions);
        };
        let revision: i64 = row.get(0);
        let document: serde_json::Value = row.get(1);
        let set: braian_model::DefinitionSet = serde_json::from_value(document)
            .map_err(|error| Error::Definitions(error.to_string()))?;
        if i64::try_from(set.model_revision).ok() != Some(revision) {
            return Err(Error::Definitions(
                "stored revision does not match the document".into(),
            ));
        }
        let group_rows = client
            .query(
                "SELECT attribute_id, part_group FROM attribute_parts WHERE catalog_id = braian_catalog()",
                &[],
            )
            .await?;
        let mut groups = std::collections::HashMap::new();
        for row in group_rows {
            let group: i32 = row.get("part_group");
            groups.insert(
                braian_model::AttributeId::from_uuid(row.get("attribute_id")),
                usize::try_from(group).unwrap_or(0),
            );
        }
        let groups = crate::split::SplitContext::assign_groups(&set, &groups);
        let cached = Arc::new(CachedDefs::from_groups(set, groups));
        self.definitions
            .write()
            .await
            .insert(self.catalog_id(), Arc::clone(&cached));
        Ok(cached)
    }

    pub(crate) async fn remember(&self, cached: Arc<CachedDefs>) {
        self.definitions
            .write()
            .await
            .insert(self.catalog_id(), cached);
    }

    pub(crate) fn pool(&self) -> &Pool {
        match self.lane {
            DbLane::Interactive => &self.interactive,
            DbLane::Bulk => &self.bulk,
            DbLane::Indexer => &self.indexer,
        }
    }

    /// The interactive pool, ignoring this store's lane.
    ///
    /// List pages use this so a bulk COPY cannot queue them.
    pub(crate) fn interactive_pool(&self) -> &Pool {
        &self.interactive
    }
}

pub fn parse_config(database_url: &str) -> Result<tokio_postgres::Config, Error> {
    database_url
        .parse::<tokio_postgres::Config>()
        .map_err(|error| Error::Url(error.to_string()))
}

pub struct PgConn {
    pub client: tokio_postgres::Client,
}

impl PgConn {
    pub async fn connect(config: tokio_postgres::Config) -> Result<Self, Error> {
        let (client, connection) = config.connect(NoTls).await?;
        tokio::spawn(async move {
            let _ = connection.await;
        });
        Ok(Self { client })
    }
}

pub async fn create_database(client: &tokio_postgres::Client, name: &str) -> Result<(), Error> {
    let name = crate::ids::plain_name(name)?;
    client
        .batch_execute(&format!("CREATE DATABASE {name}"))
        .await?;
    Ok(())
}

pub async fn drop_database(client: &tokio_postgres::Client, name: &str) -> Result<(), Error> {
    let name = crate::ids::plain_name(name)?;
    client
        .batch_execute(&format!(
            "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '{name}' AND pid <> pg_backend_pid()"
        ))
        .await?;
    let _ = client
        .batch_execute(&format!(
            "SELECT pg_terminate_backend(active_pid) FROM pg_replication_slots \
             WHERE database = '{name}' AND active_pid IS NOT NULL"
        ))
        .await;
    let slots = client
        .query(
            "SELECT slot_name, active FROM pg_replication_slots WHERE database = $1",
            &[&name],
        )
        .await?;
    for slot in slots {
        let slot_name: String = slot.get(0);
        let active: bool = slot.get(1);
        if active || crate::ids::plain_name(&slot_name).is_err() {
            continue;
        }
        let _ = client
            .batch_execute(&format!("SELECT pg_drop_replication_slot('{slot_name}')"))
            .await;
    }
    // FORCE disconnects backends and drops the catalog without waiting on
    // lingering sessions. A timed DROP flakes on large braian_demo catalogs
    // under CI load (see load job demo-2). Scripts use the same FORCE form.
    client
        .batch_execute(&format!("DROP DATABASE IF EXISTS {name} WITH (FORCE)"))
        .await?;
    Ok(())
}

impl Store {
    /// Hard-deletes objects whose earliest create change carries a complete
    /// merge origin. A later merge patch, or an incomplete origin, leaves the
    /// object. Idempotent: a second call finds nothing left to remove.
    pub async fn remove_merge_created_objects(&self) -> Result<Vec<(uuid::Uuid, String)>, Error> {
        let client = self.checkout().await?;
        let rows = client
            .query(
                "SELECT object_id, object_key FROM braian_remove_merge_created_objects()",
                &[],
            )
            .await?;
        let mut removed = Vec::with_capacity(rows.len());
        for row in rows {
            let id: uuid::Uuid = row.get(0);
            let key: String = row.get(1);
            tracing::info!(%id, %key, "removed merge-created object");
            removed.push((id, key));
        }
        Ok(removed)
    }

    /// Whether `name` (`schema.relation` or `relation`) is a live relation.
    pub async fn relation_exists(&self, name: &str) -> Result<bool, Error> {
        let client = self.checkout().await?;
        let exists: bool = client
            .query_one("SELECT to_regclass($1) IS NOT NULL", &[&name])
            .await?
            .get(0);
        Ok(exists)
    }

    /// Whether `table.column` exists in the current database.
    pub async fn column_exists(&self, table: &str, column: &str) -> Result<bool, Error> {
        let client = self.checkout().await?;
        let exists: bool = client
            .query_one(
                "SELECT EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
                )",
                &[&table, &column],
            )
            .await?
            .get(0);
        Ok(exists)
    }
}

#[cfg(test)]
mod tests {
    use super::PoolConfig;

    #[test]
    fn the_indexer_pool_is_small_and_separate_from_bulk() {
        let pools = PoolConfig::default();
        assert_eq!(pools.indexer, 2);
        assert!(pools.indexer < pools.bulk);
        assert!(pools.bulk < pools.interactive);
    }
}
