/**
 * @aiwayds/dsh-model-favor - Host mount shell.
 *
 * The host half exists so the Loader carries a row for this package, which lets
 * the client-modules scanner discover `dsh.client` and serve ./lib/client.js.
 * All behavior lives in the browser bundle.
 */
export const name = 'dsh-model-favor'

export const inject: string[] = []

export function apply(): void {
  // Intentionally empty: the browser bundle owns model-picker UI and storage.
}
