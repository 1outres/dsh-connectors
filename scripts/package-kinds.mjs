export const SCOPE = "@loutres"
export const BASE_DIRECTORY = "dsh-connectors"
export const BASE_PACKAGE = `${SCOPE}/${BASE_DIRECTORY}`
export const BASE_ROW_ID = "connector-hub"
export const DEFAULT_DIRECTORY = "dsh-connectors-default"
export const DEFAULT_PACKAGE = `${SCOPE}/${DEFAULT_DIRECTORY}`
export const DEFAULT_ROW_ID = "connector-default"
export const PACKAGE_DIRECTORIES = [BASE_DIRECTORY, DEFAULT_DIRECTORY]
export const ROW_ID_PREFIX = "connector-"
export const ROW_RESOURCES_DIRECTORY = "rows"

export function rowIdOf(name) {
  return `${ROW_ID_PREFIX}${name}`
}

export function rowNameOf(name) {
  return `${DEFAULT_PACKAGE}/${name}`
}
