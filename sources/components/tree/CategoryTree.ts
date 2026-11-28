import m from "mithril";
import type { CategoryTreeModel } from "../../models/category-tree.ts";
import { BodyTypeSelector } from "./BodyTypeSelector.ts";
import { TreeNode } from "./TreeNode.ts";

function renderLoadingHost() {
  return m("div.box.has-background-light.category-tree-panel", [
    m("div.category-tree-loading-host", [
      m(
        "div.category-tree-loading-overlay",
        { "aria-busy": "true", "aria-live": "polite" },
        m("span.loading", { "aria-label": "Loading category index" }),
      ),
      m("h3.title.is-5.mb-3", "Available Items"),
      m("p.has-text-grey.is-size-7", "Loading category index…"),
    ]),
  ]);
}

export const CategoryTree: m.Component<{
  createModel: () => CategoryTreeModel;
}> = {
  view(vnode) {
    const model = vnode.attrs.createModel();
    if (model.isLoading) return renderLoadingHost();

    return m("div.box.has-background-light.category-tree-panel", [
      m(
        "div.is-flex.is-justify-content-space-between.is-align-items-center.mb-3",
        [
          m("h3.title.is-5.mb-0", "Available Items"),
          m("div.buttons.mb-0", [
            m(
              "button.button.is-danger.is-small",
              { onclick: model.reset },
              "Reset all",
            ),
            m(
              "button.button.is-small",
              { onclick: model.collapseAll },
              "Collapse All",
            ),
            m(
              "button.button.is-small",
              {
                disabled: !model.liteReady,
                title: model.liteReady ? undefined : "Loading item list…",
                onclick: model.expandSelected,
              },
              "Expand Selected",
            ),
            m(
              "button.button.is-small",
              {
                class: model.compactDisplay ? "is-link" : "",
                onclick: model.toggleCompactDisplay,
              },
              "CompactDisplay",
            ),
          ]),
        ],
      ),
      m("div.mb-3", [
        m(
          "label.checkbox",
          {
            title:
              "When enabled, changing body color will automatically update all compatible items (heads, ears, noses, etc.) to the same color variant",
          },
          [
            m("input[type=checkbox]", {
              id: "match-body-color-checkbox",
              "aria-describedby": "match-body-color-label",
              checked: model.matchBodyColorEnabled,
              onchange: (event: Event) => {
                model.setMatchBodyColor(
                  (event.target as HTMLInputElement).checked,
                );
              },
            }),
            " Match body color",
          ],
        ),
        m(
          "p.is-size-7.has-text-grey.mt-1.ml-4",
          { id: "match-body-color-label" },
          "Auto-update heads, ears, and other items when body color changes",
        ),
      ]),
      m("div.buttons.mb-2", { id: "quick-characters" }, [
        m(
          "button.button.is-small",
          {
            id: "random-man",
            title: "A random everyday man (urban items only)",
            disabled: !model.liteReady,
            onclick: () => model.randomCharacter("male"),
          },
          "Random man",
        ),
        m(
          "button.button.is-small",
          {
            id: "random-woman",
            title: "A random everyday woman (urban items only)",
            disabled: !model.liteReady,
            onclick: () => model.randomCharacter("female"),
          },
          "Random woman",
        ),
        m(
          "div.select.is-small",
          m(
            "select",
            {
              id: "character-preset",
              disabled: !model.liteReady,
              title: "Policía de la Ciudad de Buenos Aires",
              onchange: (event: Event) => {
                const select = event.target as HTMLSelectElement;
                model.loadPreset(select.value);
                select.value = "";
              },
            },
            [
              m("option", { value: "" }, "Buenos Aires police…"),
              model.presets.map((p) => m("option", { value: p.id }, p.label)),
            ],
          ),
        ),
      ]),
      m("div.mb-3", [
        m(
          "label.checkbox",
          {
            title:
              "Hide fantasy and monster items (non-human heads, wings, tails, armour, medieval weapons...)",
          },
          [
            m("input[type=checkbox]", {
              id: "urban-only-checkbox",
              checked: model.urbanOnly,
              onchange: (event: Event) => {
                model.setUrbanOnly((event.target as HTMLInputElement).checked);
              },
            }),
            " Urban characters only",
          ],
        ),
      ]),
      m("div", [
        m(BodyTypeSelector, { model: model.bodyTypes }),
        model.roots.map((root) =>
          m(TreeNode, {
            key: root.key,
            createModel: root.createModel,
          }),
        ),
      ]),
    ]);
  },
};
