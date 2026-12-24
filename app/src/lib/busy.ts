// Something the system shows over the app and must not be interrupted: the camera, the photo and the file picker.
// iOS presents them inside the app, so neither AppState nor the layers (lib/nav.ts) know about them.
let open = 0
export const systemUiOpen = () => open > 0
export async function withSystemUi<T>(run: () => Promise<T>): Promise<T> {
  open++
  try { return await run() } finally { open-- }
}
