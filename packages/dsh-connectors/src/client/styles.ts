import { UI_CSS } from "./ui/styles"

const PAGE_CSS = `
.dshc-picks { display: flex; flex-direction: column; min-width: 0; }
.dshc-picks-count { margin: 0; padding: 8px 16px 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.dshc-picks-list { margin: 0; padding: 0; list-style: none; max-height: 320px; overflow-y: auto; }
.dshc-picks-panel { display: flex; flex-direction: column; min-width: 0; }
.dshc-picks-search {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 16px;
  border-bottom: var(--dsh-hairline-width, 0.5px) solid var(--dsw-alias-border-l4);
  color: var(--dsw-alias-label-tertiary);
}
.dshc-picks-choices { max-height: 360px; padding: 4px 8px 8px; overflow-y: auto; }
.dshc-picks-note { margin: 0; padding: 8px; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-tertiary); }
.dshc-picks-group { display: flex; align-items: center; gap: 8px; min-height: 28px; padding: 8px 8px 2px; }
.dshc-picks-group-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  color: var(--dsw-alias-label-tertiary);
}
.dshc-picks-choice {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 32px;
  padding: 4px 8px;
  border-radius: var(--dsw-radius-sm);
  font-size: 14px;
  line-height: 22px;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
}
.dshc-picks-choice:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-picks-choice:has(input:disabled) { opacity: 0.4; cursor: default; }
.dshc-picks-choice input { flex: none; width: 16px; height: 16px; margin: 0; accent-color: var(--dsw-alias-brand-primary); cursor: inherit; }
.dshc-picks-choice-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.dshc-picks-choice-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-picks-choice-id { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.dshc-picks-choice-warning { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; line-height: 16px; color: var(--dsw-alias-state-warn-label); }
.dshc-picks-choice-detail { flex: none; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.dshc-settings { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.dshc-tabs { display: flex; }
.dshc-tab-body { margin-top: 24px; }
.dshc-page { display: flex; flex-direction: column; min-width: 0; }
.dshc-page > .dshc-ui-page-title + .dshc-ui-group { margin-top: 0; }
.dshc-seat:empty { display: none; }
.dshc-fix { display: contents; }
.dshc-seat > .dshc-ui-group:first-child { margin-top: 24px; }
.dshc-form { display: flex; flex-direction: column; min-width: 0; }
.dshc-seat > .dshc-form > .dshc-ui-group:first-child { margin-top: 24px; }
.dshc-title-with-icon { display: inline-flex; align-items: center; gap: 10px; min-width: 0; }
.dshc-icon {
  box-sizing: border-box;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-secondary);
  overflow: hidden;
}
.dshc-icon[data-kind="image"] { background: transparent; }
.dshc-icon img { display: block; object-fit: contain; }
.dshc-ui-page-title .dshc-icon { width: 28px !important; height: 28px !important; }
.dshc-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
.dshc-actions-page { margin-top: 24px; }
.dshc-sign-in { display: flex; flex-direction: column; min-width: 0; }
.dshc-sign-in > * + * { border-top: var(--dsh-hairline-width, 0.5px) solid var(--dsw-alias-border-l4); }
.dshc-indent { display: inline-block; width: 16px; }
.dshc-facts {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 4px 12px;
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.dshc-facts dt { color: var(--dsw-alias-label-tertiary); }
.dshc-facts dd { margin: 0; min-width: 0; overflow-wrap: anywhere; color: var(--dsw-alias-label-primary); }
.dshc-fact { display: contents; }
.dshc-ask { display: flex; flex-direction: column; gap: 8px; text-align: start; }
.dshc-ask-title { margin: 0; font-size: 13px; line-height: 20px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.dshc-ask-body { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
.dshc-ask-body pre {
  box-sizing: border-box;
  width: 100%;
  max-height: 240px;
  margin: 0;
  padding: 8px 10px;
  overflow: auto;
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-markdown-inline-code);
  font-family: ui-monospace, monospace;
  font-size: 12px;
  line-height: 18px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-primary);
}
.dshc-ui-menu-rich { align-items: flex-start; gap: 10px; padding-top: 7px; padding-bottom: 7px; }
.dshc-ui-menu-leading { flex: none; display: inline-flex; margin-top: 1px; }
.dshc-ui-menu-leading .dshc-icon { width: 24px !important; height: 24px !important; }
.dshc-ui-menu-text { display: flex; flex-direction: column; min-width: 0; }
.dshc-ui-menu-label { font-size: 14px; line-height: 22px; }
.dshc-ui-menu-detail { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); white-space: normal; }
.dshc-ui-row[data-disabled] .dshc-ui-row-label { color: var(--dsw-alias-label-tertiary); }
.dshc-inquiry-body {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-secondary);
}
.dshc-inquiry-choices { justify-content: flex-start; flex-wrap: wrap; }
`

export const HUB_CSS = UI_CSS + PAGE_CSS
