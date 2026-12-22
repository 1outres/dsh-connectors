export function wrapClient(id, code) {
  const body = code
    .split("\n")
    .map((line) => (line.length > 0 ? `\t\t${line}` : ""))
    .join("\n")
  return [
    "window.__ModuleLoader__.load({",
    `\tid: ${JSON.stringify(id)},`,
    "\tfactory: (require) => {",
    "\t\tvar module = { exports: {} };",
    "\t\tvar exports = module.exports;",
    body,
    "\t\treturn module.exports;",
    "\t}",
    "});",
    "",
  ].join("\n")
}
