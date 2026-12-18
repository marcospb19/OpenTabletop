//! Declarative panels from the `ui` hook. Mirrors `sdk/src/ui.ts`.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Tone {
    Normal,
    Muted,
    Strong,
    Good,
    Bad,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum UiNode {
    Text {
        text: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tone: Option<Tone>,
    },
    Button {
        id: String,
        label: String,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        disabled: bool,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        primary: bool,
    },
    Row {
        children: Vec<UiNode>,
    },
    Table {
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        head: Vec<String>,
        rows: Vec<Vec<TableCell>>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum TableCell {
    Text(String),
    Number(f64),
    Node(UiNode),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PanelPlace {
    Left,
    Right,
    Bottom,
    Modal,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Panel {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub place: PanelPlace,
    pub body: Vec<UiNode>,
}

pub fn text(text: impl Into<String>) -> UiNode {
    UiNode::Text {
        text: text.into(),
        tone: None,
    }
}

pub fn button(id: impl Into<String>, label: impl Into<String>) -> UiNode {
    UiNode::Button {
        id: id.into(),
        label: label.into(),
        disabled: false,
        primary: false,
    }
}

/// Every button in `panels`, with whether it is disabled: what a press is checked against.
pub fn buttons_in(panels: &[Panel]) -> Vec<(&str, bool)> {
    fn walk<'a>(node: &'a UiNode, out: &mut Vec<(&'a str, bool)>) {
        match node {
            UiNode::Button { id, disabled, .. } => out.push((id, *disabled)),
            UiNode::Row { children } => children.iter().for_each(|c| walk(c, out)),
            UiNode::Table { rows, .. } => rows.iter().flatten().for_each(|c| {
                if let TableCell::Node(n) = c {
                    walk(n, out);
                }
            }),
            UiNode::Text { .. } => {}
        }
    }
    let mut out = Vec::new();
    panels
        .iter()
        .flat_map(|p| &p.body)
        .for_each(|n| walk(n, &mut out));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn panels_read_as_the_sdk_writes_them_and_buttons_are_found_anywhere() {
        let panels: Vec<Panel> = serde_json::from_value(json!([{
            "id": "p", "place": "bottom", "body": [
                {"kind": "text", "text": "Hi", "tone": "muted"},
                {"kind": "button", "id": "roll", "label": "Roll", "primary": true},
                {"kind": "row", "children": [{"kind": "button", "id": "a", "label": "A", "disabled": true}]},
                {"kind": "table", "rows": [["Ones", 3, {"kind": "button", "id": "score:ones", "label": "+3"}]]}
            ]
        }]))
        .unwrap();
        assert_eq!(
            buttons_in(&panels),
            [("roll", false), ("a", true), ("score:ones", false)]
        );
        let round = serde_json::to_value(&panels).unwrap();
        assert_eq!(
            round[0]["body"][1],
            json!({"kind": "button", "id": "roll", "label": "Roll", "primary": true})
        );
    }
}
