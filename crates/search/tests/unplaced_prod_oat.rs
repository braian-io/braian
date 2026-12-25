//! Unplaced search for PROD-OAT must not return unrelated QA215 keys.

use std::collections::BTreeMap;

use braian_model::{DefinitionSet, Memberships, Object, ObjectId};
use braian_rules::CompiledModel;
use braian_search::{SearchQuery, Typesense, document};
use serde_json::json;
use uuid::Uuid;

fn load_env() {
    let Ok(start) = std::env::current_dir() else {
        return;
    };
    let mut dir = Some(start);
    for _ in 0..6 {
        let Some(current) = dir else { return };
        let path = current.join(".env");
        if let Ok(text) = std::fs::read_to_string(&path) {
            for line in text.lines() {
                let line = line.trim();
                if line.is_empty() || line.starts_with('#') {
                    continue;
                }
                let Some((key, value)) = line.split_once('=') else {
                    continue;
                };
                if std::env::var_os(key).is_none() {
                    unsafe { std::env::set_var(key, value.trim_matches('"')) };
                }
            }
            return;
        }
        dir = current.parent().map(std::path::Path::to_path_buf);
    }
}

fn product(
    model: &CompiledModel,
    defs: &DefinitionSet,
    key: &str,
    name: &str,
    placed: bool,
) -> serde_json::Value {
    let number = model.attribute_by_key("number").expect("number").id;
    let name_id = model.attribute_by_key("name").expect("name").id;
    let mut values = BTreeMap::new();
    values.insert(number, json!(key));
    values.insert(name_id, json!({ "en": name }));
    let mut groups = Memberships::new();
    if placed {
        let food = defs
            .structures
            .iter()
            .find(|item| item.key == "food")
            .expect("food");
        let plant = food
            .groups
            .iter()
            .find(|item| item.key == "plant_drinks")
            .expect("plant_drinks");
        groups.insert(food.id, plant.id);
    }
    let object = Object {
        id: ObjectId::from_uuid(Uuid::now_v7()),
        type_id: model.type_id("product").expect("product"),
        model_revision: defs.model_revision,
        groups,
        values,
    };
    document(model, defs, &object, key, "product", 1, 1, false)
}

#[tokio::test]
async fn unplaced_prod_oat_search_hides_unrelated_qa215_keys() {
    load_env();
    let Ok(url) = std::env::var("TYPESENSE_URL") else {
        eprintln!("skip: TYPESENSE_URL is unset");
        return;
    };
    let Ok(key) = std::env::var("TYPESENSE_API_KEY") else {
        eprintln!("skip: TYPESENSE_API_KEY is unset");
        return;
    };
    if url.is_empty() {
        eprintln!("skip: TYPESENSE_URL is empty");
        return;
    }

    let defs: DefinitionSet =
        serde_json::from_str(include_str!("../../server/demo/definitions.json")).unwrap();
    let model = CompiledModel::compile(&defs).unwrap();
    let alias = format!("u{}", Uuid::now_v7().simple());
    let search = Typesense::new(url, key).with_alias(&alias);
    let collection = format!("{alias}_v1");
    search.create_collection(&collection, &defs).await.unwrap();
    search.upsert_alias(&collection).await.unwrap();

    let docs = vec![
        product(&model, &defs, "PROD-OAT", "Organic oat drink", true),
        product(
            &model,
            &defs,
            "QA215NPmw9nsAAAA",
            "Decoy QA215NPmw9nsAAAA",
            false,
        ),
        product(
            &model,
            &defs,
            "QA215NPmw9nsBBBB",
            "Decoy QA215NPmw9nsBBBB",
            false,
        ),
    ];
    search.import(&collection, &docs).await.unwrap();

    let unplaced = search
        .search(&SearchQuery {
            text: "PROD-OAT".into(),
            language: "en".into(),
            filter_by: "type_key:=product && groups:=food:unplaced".into(),
            page: 1,
            per_page: 20,
            ..SearchQuery::default()
        })
        .await
        .unwrap();
    let unplaced_keys: Vec<String> = unplaced
        .hits
        .iter()
        .filter_map(|hit| hit.document.get("key").and_then(|value| value.as_str()))
        .map(str::to_owned)
        .collect();
    assert!(
        unplaced_keys
            .iter()
            .all(|item| !item.starts_with("QA215NPmw9ns")),
        "{unplaced_keys:?}"
    );
    assert!(!unplaced_keys.iter().any(|item| item == "PROD-OAT"));

    let ranked = search
        .search(&SearchQuery {
            text: "PROD-OAT".into(),
            language: "en".into(),
            filter_by: "type_key:=product".into(),
            page: 1,
            per_page: 20,
            ..SearchQuery::default()
        })
        .await
        .unwrap();
    let ranked_keys: Vec<String> = ranked
        .hits
        .iter()
        .filter_map(|hit| hit.document.get("key").and_then(|value| value.as_str()))
        .map(str::to_owned)
        .collect();
    assert_eq!(ranked_keys.first().map(String::as_str), Some("PROD-OAT"));

    let prefix = search
        .search(&SearchQuery {
            text: "PROD-OA".into(),
            language: "en".into(),
            filter_by: "type_key:=product".into(),
            page: 1,
            per_page: 20,
            ..SearchQuery::default()
        })
        .await
        .unwrap();
    assert!(
        prefix.hits.iter().any(
            |hit| hit.document.get("key").and_then(|value| value.as_str()) == Some("PROD-OAT")
        ),
        "{prefix:?}"
    );

    let typo = search
        .search(&SearchQuery {
            text: "orgonic".into(),
            language: "en".into(),
            filter_by: "type_key:=product".into(),
            page: 1,
            per_page: 20,
            ..SearchQuery::default()
        })
        .await
        .unwrap();
    assert!(
        typo.hits.iter().any(
            |hit| hit.document.get("key").and_then(|value| value.as_str()) == Some("PROD-OAT")
        ),
        "{typo:?}"
    );

    let _ = search.drop_collection(&collection).await;
}
