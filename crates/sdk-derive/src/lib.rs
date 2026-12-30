//! `#[derive(Name)]`: see `Name` in `opentabletop-sdk`.

use std::collections::HashSet;

use proc_macro2::TokenStream;
use quote::{format_ident, quote};
use syn::ext::IdentExt;
use syn::{Data, DeriveInput, Error, Fields, Ident, LitStr, Result, Type, Variant};

/// Makes an enum's variants the names of something in the manifest: `RedDisc` is
/// `"red-disc"` there, unless `#[name("...")]` above it says otherwise. A variant
/// can be made of other names, and stands for one with each of them: with
/// `#[name("hand-{0}")]`, `Of(Seat)` is `"hand-red"`, `"hand-yellow"` and so on.
#[proc_macro_derive(Name, attributes(name))]
pub fn name(input: proc_macro::TokenStream) -> proc_macro::TokenStream {
    let input = syn::parse_macro_input!(input as DeriveInput);
    expand(&input)
        .unwrap_or_else(Error::into_compile_error)
        .into()
}

struct Named<'a> {
    variant: &'a Ident,
    /// The names it's made of.
    of: Vec<&'a Type>,
    /// Its text; if it's made of others, with a place for each.
    text: LitStr,
}

fn expand(input: &DeriveInput) -> Result<TokenStream> {
    let Data::Enum(data) = &input.data else {
        return Err(Error::new_spanned(&input.ident, "names are an enum"));
    };
    if !input.generics.params.is_empty() {
        return Err(Error::new_spanned(
            &input.generics,
            "an enum of names has no parameters",
        ));
    }
    let mut taken = HashSet::new();
    let mut names = Vec::new();
    for variant in &data.variants {
        let name = named(variant)?;
        let text = name.text.value();
        if !taken.insert(text.clone()) {
            let message = format!("there's already a name {text:?} here");
            return Err(Error::new_spanned(variant, message));
        }
        names.push(name);
    }

    let name = &input.ident;
    let (body, beside) = match names.iter().all(|n| n.of.is_empty()) {
        true => (simple(&names), TokenStream::new()),
        false => made_of_others(name, &names),
    };
    Ok(quote! {
        const _: () = {
            #beside
            impl ::opentabletop_sdk::Name for #name { #body }
        };

        impl ::opentabletop_sdk::serde::Serialize for #name {
            fn serialize<S: ::opentabletop_sdk::serde::Serializer>(
                &self,
                serializer: S,
            ) -> ::core::result::Result<S::Ok, S::Error> {
                serializer.serialize_str(::opentabletop_sdk::Name::id(*self))
            }
        }

        impl<'de> ::opentabletop_sdk::serde::Deserialize<'de> for #name {
            fn deserialize<D: ::opentabletop_sdk::serde::Deserializer<'de>>(
                deserializer: D,
            ) -> ::core::result::Result<Self, D::Error> {
                ::opentabletop_sdk::read_name(deserializer)
            }
        }
    })
}

/// Every text is known here.
fn simple(names: &[Named]) -> TokenStream {
    let variants: Vec<_> = names.iter().map(|n| n.variant).collect();
    let texts: Vec<_> = names.iter().map(|n| &n.text).collect();
    quote! {
        const ALL: &'static [Self] = &[#(Self::#variants),*];

        fn id(self) -> &'static str {
            match self { #(Self::#variants => #texts),* }
        }

        fn from_id(id: &str) -> ::core::option::Option<Self> {
            match id {
                #(#texts => ::core::option::Option::Some(Self::#variants),)*
                _ => ::core::option::Option::None,
            }
        }
    }
}

/// The names in them are declared elsewhere: their texts are put together when
/// they're first asked for.
fn made_of_others(name: &Ident, names: &[Named]) -> (TokenStream, TokenStream) {
    let all = |of: &Type| quote!(<#of as ::opentabletop_sdk::Name>::ALL);
    let make = |name: &Named, parts: &[TokenStream]| {
        let variant = name.variant;
        match parts {
            [] => quote!(Self::#variant),
            _ => quote!(Self::#variant(#(#parts),*)),
        }
    };

    let counts = names.iter().map(|n| {
        let parts = n.of.iter().map(|of| all(of));
        quote!(1 #(* #parts.len())*)
    });
    let first = &names[0];
    let firsts: Vec<_> = first.of.iter().map(|of| all(of)).collect();
    let first = make(
        first,
        &firsts.iter().map(|a| quote!(#a[0])).collect::<Vec<_>>(),
    );
    // A loop in a loop for each name it's made of, the last of them the innermost.
    let fill = names.iter().map(|n| {
        let at: Vec<_> = (0..n.of.len()).map(|i| format_ident!("at{i}")).collect();
        let parts = n.of.iter().zip(&at).map(|(of, at)| (all(of), at));
        let made = make(
            n,
            &parts
                .clone()
                .map(|(all, at)| quote!(#all[#at]))
                .collect::<Vec<_>>(),
        );
        let put = quote! { all[n] = #made; n += 1; };
        parts.rev().fold(put, |inside, (all, at)| {
            quote! { let mut #at = 0; while #at < #all.len() { #inside #at += 1; } }
        })
    });
    let texts = names.iter().map(|n| {
        let (variant, text) = (n.variant, &n.text);
        let parts: Vec<_> = (0..n.of.len()).map(|i| format_ident!("part{i}")).collect();
        match parts.is_empty() {
            true => quote!(#name::#variant => ::std::string::String::from(#text)),
            false => quote! {
                #name::#variant(#(#parts),*) =>
                    ::std::format!(#text, #(::opentabletop_sdk::Name::id(#parts)),*)
            },
        }
    });
    let body = quote! {
        const ALL: &'static [Self] = &{
            let mut all = [#first; 0 #(+ #counts)*];
            let mut n = 0;
            #({ #fill })*
            all
        };

        fn id(self) -> &'static str {
            texts().of(self)
        }

        fn from_id(id: &str) -> ::core::option::Option<Self> {
            texts().find(id)
        }
    };
    let beside = quote! {
        fn texts() -> &'static ::opentabletop_sdk::Texts<#name> {
            static TEXTS: ::std::sync::LazyLock<::opentabletop_sdk::Texts<#name>> =
                ::std::sync::LazyLock::new(|| {
                    ::opentabletop_sdk::Texts::new(|name| match name { #(#texts),* })
                });
            &TEXTS
        }
    };
    (body, beside)
}

fn named(variant: &Variant) -> Result<Named<'_>> {
    let of = match &variant.fields {
        Fields::Unit => vec![],
        Fields::Unnamed(fields) => fields.unnamed.iter().map(|f| &f.ty).collect(),
        Fields::Named(_) => {
            let message = "what a name is made of goes in brackets: `Of(Seat)`";
            return Err(Error::new_spanned(variant, message));
        }
    };
    let mut given = variant.attrs.iter().filter(|a| a.path().is_ident("name"));
    let text = match given.next() {
        Some(attribute) => {
            let text: LitStr = attribute.parse_args()?;
            if text.value().is_empty() {
                return Err(Error::new_spanned(attribute, "a name can't be empty"));
            }
            text
        }
        None if of.is_empty() => {
            let text = kebab_case(&variant.ident.unraw().to_string());
            LitStr::new(&text, variant.ident.span())
        }
        None => {
            let message = "say how its text is made, as in `#[name(\"hand-{0}\")]`";
            return Err(Error::new_spanned(variant, message));
        }
    };
    if let Some(second) = given.next() {
        return Err(Error::new_spanned(second, "it already has a name"));
    }
    Ok(Named {
        variant: &variant.ident,
        of,
        text,
    })
}

/// Every capital starts a word, as in serde's `kebab-case`.
fn kebab_case(variant: &str) -> String {
    let mut out = String::new();
    for c in variant.chars() {
        if c.is_uppercase() && !out.is_empty() {
            out.push('-');
        }
        out.extend(c.to_lowercase());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn refusal(input: &str) -> String {
        expand(&syn::parse_str(input).unwrap())
            .unwrap_err()
            .to_string()
    }

    #[test]
    fn names_are_kebab_case() {
        for (variant, id) in [
            ("Red", "red"),
            ("RedDisc", "red-disc"),
            ("D6", "d6"),
            ("Row2Left", "row2-left"),
        ] {
            assert_eq!(kebab_case(variant), id);
        }
    }

    #[test]
    fn what_cant_be_a_name_is_refused() {
        for (input, why) in [
            ("struct Seat;", "names are an enum"),
            ("enum Seat<T> { Red }", "an enum of names has no parameters"),
            (
                "enum Hand { Of { seat: Seat } }",
                "what a name is made of goes in brackets: `Of(Seat)`",
            ),
            (
                "enum Hand { Of(Seat) }",
                r#"say how its text is made, as in `#[name("hand-{0}")]`"#,
            ),
            (
                r#"enum Seat { Red, #[name("red")] Crimson }"#,
                r#"there's already a name "red" here"#,
            ),
            (
                r#"enum Seat { #[name("a")] #[name("b")] Red }"#,
                "it already has a name",
            ),
            (r#"enum Seat { #[name("")] Red }"#, "a name can't be empty"),
            ("enum Seat { #[name(6)] Red }", "expected string literal"),
        ] {
            assert_eq!(refusal(input), why, "{input}");
        }
    }
}
