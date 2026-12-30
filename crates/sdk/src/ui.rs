//! What `sdk/src/ui.ts` has to put panels together with.

pub use opentabletop_engine::Panel;
pub use opentabletop_engine::ui::{ButtonIcon, PanelPlace, TableCell, Tone, UiNode, button, text};

pub fn text_in(tone: Tone, text: impl Into<String>) -> UiNode {
    UiNode::Text {
        text: text.into(),
        tone: Some(tone),
        short: None,
    }
}

/// What a button can have besides its label: `ButtonOptions { disabled: true, ..Default::default() }`.
#[derive(Default)]
pub struct ButtonOptions {
    pub disabled: bool,
    pub primary: bool,
    /// What it says once pressed, if it takes a second press.
    pub confirm: Option<String>,
    pub icon: Option<ButtonIcon>,
}

pub fn button_with(
    id: impl Into<String>,
    label: impl Into<String>,
    options: ButtonOptions,
) -> UiNode {
    let ButtonOptions {
        disabled,
        primary,
        confirm,
        icon,
    } = options;
    UiNode::Button {
        id: id.into(),
        label: label.into(),
        disabled,
        primary,
        confirm,
        icon,
        quiet: false,
        chosen: false,
    }
}

/// The button for what the player most likely wants.
pub fn primary_button(id: impl Into<String>, label: impl Into<String>) -> UiNode {
    let options = ButtonOptions {
        primary: true,
        ..Default::default()
    };
    button_with(id, label, options)
}

pub fn row(children: Vec<UiNode>) -> UiNode {
    UiNode::Row { children }
}
