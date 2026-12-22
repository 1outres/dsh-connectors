export const UI_CSS = `
.dshc-ui-group { display: flex; flex-direction: column; min-width: 0; margin-top: 24px; }
.dshc-ui-group:first-child { margin-top: 0; }
.dshc-ui-group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 20px;
  margin-bottom: 8px;
  padding: 0 4px;
}
.dshc-ui-group-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  color: var(--dsw-alias-label-tertiary);
}
.dshc-ui-heading-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-ui-group-frame {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: var(--dsh-hairline-width, 0.5px) solid var(--dsw-alias-settings-card-stroke);
  border-radius: var(--dsw-radius-md);
  overflow: hidden;
}
.dshc-ui-group-frame > * + * {
  border-top: var(--dsh-hairline-width, 0.5px) solid var(--dsw-alias-border-l4);
}
.dshc-ui-page-title {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 32px;
  margin-bottom: 16px;
}
.dshc-ui-page-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
}
.dshc-ui-row {
  box-sizing: border-box;
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  min-height: 52px;
  padding: 10px 16px;
  color: var(--dsw-alias-label-primary);
  text-decoration: none;
}
.dshc-ui-row[data-density="compact"] { min-height: 40px; padding-top: 6px; padding-bottom: 6px; }
.dshc-ui-row[data-kind="block"] { flex-direction: column; align-items: stretch; gap: 8px; }
.dshc-ui-row-line { display: flex; align-items: center; gap: 12px; min-width: 0; }
.dshc-ui-row-block { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dshc-ui-row-leading { flex: none; display: inline-flex; align-items: center; color: var(--dsw-alias-label-secondary); }
.dshc-ui-row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; text-align: left; }
.dshc-ui-row-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  line-height: 22px;
  color: var(--dsw-alias-label-primary);
}
.dshc-ui-row-meta {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}
.dshc-ui-row-meta[data-tone="danger"] { color: var(--dsw-alias-state-error-primary); white-space: normal; }
.dshc-ui-row-meta[data-tone="warning"] { color: var(--dsw-alias-state-warn-label); white-space: normal; }
.dshc-ui-row-detail {
  margin-top: 4px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
  white-space: normal;
  overflow-wrap: anywhere;
}
.dshc-ui-row-detail[data-tone="danger"] { color: var(--dsw-alias-state-error-primary); }
.dshc-ui-row-detail[data-tone="warning"] { color: var(--dsw-alias-state-warn-label); }
.dshc-ui-note-text {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 14px;
  line-height: 22px;
  color: var(--dsw-alias-label-secondary);
  white-space: normal;
  overflow-wrap: anywhere;
}
.dshc-ui-note-text[data-tone="danger"] { color: var(--dsw-alias-state-error-primary); }
.dshc-ui-note-text[data-tone="warning"] { color: var(--dsw-alias-state-warn-label); }
.dshc-ui-button-row {
  width: 100%;
  border: none;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dshc-ui-group-frame > * + .dshc-ui-button-row {
  border-top: var(--dsh-hairline-width, 0.5px) solid var(--dsw-alias-border-l4);
}
.dshc-ui-button-row:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-ui-button-row[data-tone="danger"] .dshc-ui-row-label { color: var(--dsw-alias-state-error-primary); }
.dshc-ui-button-row[data-tone="danger"]:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-danger); }
.dshc-ui-button-row:disabled { opacity: 0.4; cursor: default; }
.dshc-ui-button-row:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.dshc-ui-row-trailing {
  position: relative;
  z-index: 1;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  max-width: 65%;
  min-width: 0;
}
.dshc-ui-row-trailing:has([aria-expanded="true"]) { z-index: 2; }
.dshc-ui-row-open {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  padding: 0;
  border: none;
  background: transparent;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.dshc-ui-row-open::after { content: ""; position: absolute; inset: 0; }
.dshc-ui-row-open:focus-visible { outline: none; }
.dshc-ui-row-open:focus-visible::after {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
  border-radius: inherit;
}
.dshc-ui-row[data-kind="open"]:hover,
.dshc-ui-row[data-kind="link"]:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-ui-row[data-kind="link"]:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.dshc-ui-row-chevron { flex: none; display: inline-flex; margin-right: -4px; color: var(--dsw-alias-label-tertiary); }
.dshc-ui-row[data-expanded] .dshc-ui-row-chevron { transform: rotate(90deg); }
.dshc-ui-add-row {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  min-height: 44px;
  margin-top: 8px;
  padding: 0 16px;
  border: 1px dashed var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md);
  background: transparent;
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dshc-ui-group-frame > .dshc-ui-add-row { margin-top: 0; border: none; border-radius: 0; }
.dshc-ui-add-row:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dshc-ui-add-row:disabled { opacity: 0.4; cursor: default; }
.dshc-ui-back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  margin: 0 0 8px -8px;
  padding: 0 8px 0 4px;
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dshc-ui-back:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }

.dshc-ui-button {
  box-sizing: border-box;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 36px;
  padding: 0 14px;
  border: none;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  white-space: nowrap;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
}
.dshc-ui-button[data-variant="primary"] {
  min-width: 72px;
  background: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-label-primary-foreground);
}
.dshc-ui-button[data-variant="primary"]:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.dshc-ui-button[data-variant="primary"][data-tone="danger"] {
  background: var(--dsw-alias-state-error-primary);
  color: var(--dsw-alias-label-primary-foreground);
}
.dshc-ui-button[data-variant="primary"][data-tone="danger"]:hover:not(:disabled) { opacity: 0.88; }
.dshc-ui-button[data-variant="secondary"],
.dshc-ui-button[data-variant="row"] {
  box-shadow: inset 0 0 0 var(--dsh-hairline-width, 0.5px) var(--dsw-alias-border-l3);
}
.dshc-ui-button[data-variant="secondary"] { min-width: 72px; }
.dshc-ui-button[data-variant="secondary"]:hover:not(:disabled),
.dshc-ui-button[data-variant="row"]:hover:not(:disabled),
.dshc-ui-button[data-variant="icon"]:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-ui-button[data-variant="row"] {
  height: 28px;
  padding: 0 10px;
  border-radius: var(--dsw-radius-sm);
  font-size: 12px;
  line-height: 18px;
}
.dshc-ui-button[data-variant="icon"] {
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-secondary);
}
.dshc-ui-button[data-tone="danger"]:not([data-variant="primary"]) { color: var(--dsw-alias-state-error-primary); }
.dshc-ui-button[data-tone="danger"]:not([data-variant="primary"]):hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover-danger);
}
.dshc-ui-button:disabled { opacity: 0.4; cursor: default; }
.dshc-ui-button:focus-visible,
.dshc-ui-switch:focus-visible,
.dshc-ui-select:focus-visible,
.dshc-ui-back:focus-visible,
.dshc-ui-add-row:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}

.dshc-ui-switch {
  box-sizing: border-box;
  position: relative;
  flex: none;
  width: 36px;
  height: 20px;
  padding: 2px;
  border: 0;
  border-radius: 999px;
  background: var(--dsw-alias-border-l3);
  cursor: pointer;
}
.dshc-ui-switch[aria-checked="true"] { background: var(--dsw-alias-brand-primary); }
.dshc-ui-switch:disabled { cursor: default; opacity: 0.5; }
.dshc-ui-switch-thumb {
  display: block;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-switch-thumb);
  transition: transform 0.12s ease;
}
.dshc-ui-switch[aria-checked="true"] .dshc-ui-switch-thumb {
  background: var(--dsw-alias-label-primary-foreground);
  transform: translateX(16px);
}

.dshc-ui-segmented {
  flex: none;
  display: inline-grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: 2px;
  min-width: 0;
  margin: 0;
  padding: 3px;
  border: 0;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-interactive-bg-hover);
}
.dshc-ui-segment {
  box-sizing: border-box;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  padding: 0 12px;
  border-radius: var(--dsw-radius-sm);
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  white-space: nowrap;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dshc-ui-segment-input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: inherit; }
.dshc-ui-segment:hover { color: var(--dsw-alias-label-primary); }
.dshc-ui-segment[data-checked] {
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: var(--dsw-elevation-soft);
  color: var(--dsw-alias-label-primary);
}
.dshc-ui-segment:has(.dshc-ui-segment-input:focus-visible) {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -1px;
}
.dshc-ui-segmented:disabled .dshc-ui-segment,
.dshc-ui-segment[data-disabled] { cursor: default; opacity: 0.4; }

.dshc-ui-select {
  box-sizing: border-box;
  position: relative;
  display: inline-flex;
  align-items: center;
  min-width: 160px;
  max-width: 100%;
  height: 32px;
  padding: 0;
  border: var(--dsh-hairline-width, 0.5px) solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  color: var(--dsw-alias-label-primary);
}
.dshc-ui-select:focus-within { border-color: var(--dsw-alias-state-business-primary); }
.dshc-ui-select[data-disabled], .dshc-ui-select:disabled { opacity: 0.4; }
.dshc-ui-select-input {
  appearance: none;
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0 30px 0 10px;
  border: none;
  outline: none;
  background: transparent;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.dshc-ui-select-input option { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dshc-ui-select-chevron {
  position: absolute;
  right: 10px;
  display: inline-flex;
  pointer-events: none;
  color: var(--dsw-alias-label-tertiary);
}
.dshc-ui-search-select { display: inline-flex; max-width: 100%; }
button.dshc-ui-select { padding: 0 30px 0 10px; cursor: pointer; text-align: left; }
button.dshc-ui-select:disabled { cursor: default; }
.dshc-ui-select-value { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-ui-popover {
  box-sizing: border-box;
  position: fixed;
  z-index: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
  box-shadow: var(--dsw-elevation-prominent);
}
.dshc-ui-popover-search {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 40px;
  padding: 0 12px;
  border-bottom: var(--dsh-hairline-width, 0.5px) solid var(--dsw-alias-border-l4);
  color: var(--dsw-alias-label-tertiary);
}
.dshc-ui-popover-input {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: none;
  outline: none;
  background: transparent;
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  color: var(--dsw-alias-label-primary);
}
.dshc-ui-popover-input::placeholder { color: var(--dsw-alias-label-dimmed); }
.dshc-ui-popover-list { flex: 1; min-height: 0; padding: 4px; overflow-y: auto; }
.dshc-ui-popover-option {
  padding: 5px 8px;
  border-radius: var(--dsw-radius-sm);
  font-size: 14px;
  line-height: 22px;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
}
.dshc-ui-popover-option[data-active] { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-ui-popover-option[aria-selected="true"] { font-weight: 500; }
.dshc-ui-popover-option[aria-disabled="true"] { opacity: 0.4; cursor: default; }
.dshc-ui-popover-group {
  padding: 8px 8px 2px;
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  color: var(--dsw-alias-label-tertiary);
}
.dshc-ui-menu { padding: 4px; overflow-y: auto; }
.dshc-ui-picker { display: inline-flex; max-width: 100%; }
button.dshc-ui-picker-trigger { height: auto; min-height: 32px; padding-top: 3px; padding-bottom: 3px; }
.dshc-ui-picker-picked { display: flex; flex-wrap: wrap; gap: 4px 10px; min-width: 0; }
.dshc-ui-picker-placeholder { color: var(--dsw-alias-label-dimmed); }
.dshc-ui-picker-chip { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dshc-ui-picker-option { display: flex; align-items: center; gap: 8px; }
.dshc-ui-picker-option[aria-selected="true"] { font-weight: 500; }
.dshc-ui-picker-image {
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  object-fit: cover;
  background: var(--dsw-alias-border-l4);
}
.dshc-ui-picker-text { display: flex; flex-direction: column; min-width: 0; }
.dshc-ui-picker-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-ui-picker-detail { font-size: 12px; line-height: 16px; font-weight: 400; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-ui-menu-item {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 32px;
  padding: 5px 8px;
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  text-align: left;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
}
.dshc-ui-menu-item:hover:not(:disabled), .dshc-ui-menu-item:focus-visible {
  outline: none;
  background: var(--dsw-alias-interactive-bg-hover);
}
.dshc-ui-menu-item[data-tone="danger"] { color: var(--dsw-alias-state-error-primary); }
.dshc-ui-menu-item:disabled { opacity: 0.4; cursor: default; }
.dshc-ui-popover-none { margin: 0; padding: 8px; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-tertiary); }

.dshc-ui-field {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: 240px;
  max-width: 100%;
  height: 32px;
  padding: 0 10px;
  border: var(--dsh-hairline-width, 0.5px) solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
}
.dshc-ui-field[data-width="fill"] { width: 100%; }
.dshc-ui-field[data-width="compact"] { width: 88px; }
.dshc-ui-field:focus-within { border-color: var(--dsw-alias-state-business-primary); }
.dshc-ui-field[data-invalid] { border-color: var(--dsw-alias-state-error-primary); }
.dshc-ui-field[data-disabled] { opacity: 0.4; }
.dshc-ui-field-input {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: none;
  outline: none;
  background: transparent;
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  color: var(--dsw-alias-label-primary);
}
.dshc-ui-field-input::placeholder { color: var(--dsw-alias-label-dimmed); }
@media (pointer: coarse) {
  .dshc-ui-field-input, .dshc-ui-popover-input { font-size: 16px; }
}
.dshc-ui-field-counter {
  flex: none;
  font-size: 12px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary);
}
.dshc-ui-field-counter[data-full] { color: var(--dsw-alias-state-error-primary); }
.dshc-ui-textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 64px;
  padding: 6px 10px;
  resize: vertical;
  border: var(--dsh-hairline-width, 0.5px) solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-md);
  outline: none;
  background: var(--dsw-alias-bg-layer-1);
  font: inherit;
  font-family: ui-monospace, monospace;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-primary);
}
.dshc-ui-textarea::placeholder { color: var(--dsw-alias-label-dimmed); }
.dshc-ui-textarea:focus { border-color: var(--dsw-alias-state-business-primary); }
.dshc-ui-textarea[data-invalid] { border-color: var(--dsw-alias-state-error-primary); }
.dshc-ui-textarea:disabled { opacity: 0.4; }
.dshc-ui-textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 64px;
  padding: 6px 10px;
  resize: vertical;
  border: var(--dsh-hairline-width, 0.5px) solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-md);
  outline: none;
  background: var(--dsw-alias-bg-layer-1);
  font: inherit;
  font-family: ui-monospace, monospace;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-primary);
}
.dshc-ui-textarea::placeholder { color: var(--dsw-alias-label-dimmed); }
.dshc-ui-textarea:focus { border-color: var(--dsw-alias-state-business-primary); }
.dshc-ui-textarea[data-invalid] { border-color: var(--dsw-alias-state-error-primary); }
.dshc-ui-textarea[data-flag="warning"] { border-color: var(--dsw-alias-state-warn-primary); }
.dshc-ui-textarea:disabled { opacity: 0.4; }
.dshc-ui-secret-editor { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }

.dshc-ui-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  color: var(--dsw-alias-label-secondary);
}
.dshc-ui-pill-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.dshc-ui-pill[data-tone="success"] .dshc-ui-pill-dot { background: var(--dsw-alias-state-success-primary); }
.dshc-ui-pill[data-tone="warning"] { color: var(--dsw-alias-state-warn-label); }
.dshc-ui-pill[data-tone="warning"] .dshc-ui-pill-dot { background: var(--dsw-alias-state-warn-primary); }
.dshc-ui-pill[data-tone="danger"] { color: var(--dsw-alias-state-error-primary); }
.dshc-ui-pill[data-tone="danger"] .dshc-ui-pill-dot { background: var(--dsw-alias-state-error-primary); }
.dshc-ui-pill[data-tone="busy"] .dshc-ui-pill-dot {
  box-sizing: border-box;
  width: 9px;
  height: 9px;
  border: 1.5px solid var(--dsw-alias-state-business-primary);
  border-right-color: transparent;
  background: transparent;
  animation: dshc-ui-spin 0.9s linear infinite;
}
@keyframes dshc-ui-spin { to { transform: rotate(360deg); } }
@media (max-width: 640px) {
  .dshc-ui-row[data-density="compact"] .dshc-ui-row-label,
  .dshc-ui-row[data-density="compact"] .dshc-ui-row-meta { white-space: normal; overflow-wrap: anywhere; }
  .dshc-ui-segment { padding: 0 8px; }
}
@media (prefers-reduced-motion: reduce) {
  .dshc-ui-pill[data-tone="busy"] .dshc-ui-pill-dot { animation: none; border-right-color: var(--dsw-alias-state-business-primary); }
  .dshc-ui-switch-thumb { transition: none; }
}

.dshc-ui-tag {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border: var(--dsh-hairline-width, 0.5px) solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-xs);
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  color: var(--dsw-alias-label-secondary);
}
.dshc-ui-code {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 2px 6px;
  border-radius: var(--dsw-radius-xs);
  background: var(--dsw-alias-markdown-inline-code);
  font-family: ui-monospace, monospace;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-primary);
  user-select: all;
}
@media (max-width: 640px) {
  .dshc-ui-code { white-space: normal; overflow-wrap: anywhere; }
}

.dshc-ui-empty {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 240px;
  padding: 32px;
  text-align: center;
}
.dshc-ui-empty-icon { display: inline-flex; color: var(--dsw-alias-label-tertiary); }
.dshc-ui-empty-title { margin: 0; font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-secondary); }
.dshc-ui-empty-detail {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  max-width: 100%;
  margin-top: -8px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
  overflow-wrap: anywhere;
}
.dshc-ui-error { margin: 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-state-error-primary); }
.dshc-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
`
