// Web / desktop: the browser's file dialog; an empty list when it was cancelled.
export function fileDialog({ accept = '', multiple = false, folder = false } = {}): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.webkitdirectory = folder
    input.hidden = true
    // In the page while the dialog is open: WebKit (the Mac app, Safari) may garbage-collect a loose input
    // meanwhile and then drops the choice without any event (bugs.webkit.org/show_bug.cgi?id=201289).
    document.body.append(input)
    const done = () => { input.remove(); resolve(Array.from(input.files ?? [])) }
    input.addEventListener('change', done)
    input.addEventListener('cancel', done)
    input.click()
  })
}
