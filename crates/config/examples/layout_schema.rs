fn main() {
    let schema = braian_config::layout_doc_schema();
    println!(
        "{}",
        serde_json::to_string_pretty(&schema).expect("schema serializes")
    );
}
