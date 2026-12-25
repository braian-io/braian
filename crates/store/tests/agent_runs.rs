//! Agent run list limits, newest-first order, and proposal LATERAL reads.

use braian_store::testing::TestDb;
use braian_store::{NewAgentRun, PrincipalKind};
use uuid::Uuid;

#[tokio::test]
async fn list_agent_runs_is_newest_first_and_honours_limit() {
    let db = TestDb::create().await;
    let human = db
        .store()
        .create_principal(PrincipalKind::Human, "ada")
        .await
        .unwrap();
    let mut ids = Vec::new();
    for index in 0..55 {
        let id = Uuid::now_v7();
        db.store()
            .insert_agent_run(&NewAgentRun {
                id,
                user_id: None,
                principal_id: human.as_uuid(),
                workspace_id: None,
                title: format!("run {index}"),
                context: serde_json::json!({}),
            })
            .await
            .unwrap();
        ids.push(id);
    }
    let listed = db
        .store()
        .list_agent_runs(human.as_uuid(), None, 50, None)
        .await
        .unwrap();
    assert_eq!(listed.len(), 50);
    assert_eq!(listed[0].id, ids[54]);
    assert_eq!(listed[49].id, ids[5]);
    assert!(
        listed
            .windows(2)
            .all(|pair| pair[0].created_at >= pair[1].created_at)
    );

    let page = db
        .store()
        .list_agent_runs(human.as_uuid(), None, 10, Some(listed[9].created_at))
        .await
        .unwrap();
    assert_eq!(page.len(), 10);
    assert!(page.iter().all(|run| run.created_at < listed[9].created_at));
}

#[tokio::test]
async fn agent_run_proposals_reads_the_first_row_in_one_pass() {
    let db = TestDb::create().await;
    let human = db
        .store()
        .create_principal(PrincipalKind::Human, "ada")
        .await
        .unwrap();
    let agent = db
        .store()
        .create_principal(PrincipalKind::Agent, "scout")
        .await
        .unwrap();
    let run_id = Uuid::now_v7();
    db.store()
        .insert_agent_run(&NewAgentRun {
            id: run_id,
            user_id: None,
            principal_id: agent.as_uuid(),
            workspace_id: None,
            title: "rename".into(),
            context: serde_json::json!({}),
        })
        .await
        .unwrap();
    let proposal_id = Uuid::now_v7();
    db.store()
        .create_proposal(
            proposal_id,
            "Rename one product",
            "agent",
            agent,
            Some(human),
            false,
            &[braian_store::ProposalRow {
                id: Uuid::now_v7(),
                object_id: None,
                object_key: Some("SKU-1".into()),
                type_key: Some("item".into()),
                base_version: None,
                patch: serde_json::json!({ "values": { "name": "Chair" } }),
                status: "pending".into(),
                conflict: false,
                position: 0,
            }],
        )
        .await
        .unwrap();
    db.store()
        .attach_proposal_to_run(proposal_id, run_id)
        .await
        .unwrap();
    let links = db.store().agent_run_proposals(run_id).await.unwrap();
    assert_eq!(links.len(), 1);
    assert_eq!(links[0].object_key.as_deref(), Some("SKU-1"));
    assert_eq!(links[0].patch["values"]["name"], "Chair");
}
