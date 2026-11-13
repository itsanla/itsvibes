import { renderAsync } from 'docx-preview'
import { fitWidth } from './fit'

export async function render(data: ArrayBuffer, box: HTMLElement) {
  await renderAsync(data, box, undefined, {
    inWrapper: true,
    breakPages: true,
    ignoreLastRenderedPageBreak: true,
    renderComments: false,
    renderChanges: false,
  })
  const wrapper = box.querySelector<HTMLElement>('.docx-wrapper')
  if (wrapper) fitWidth(wrapper)
}
