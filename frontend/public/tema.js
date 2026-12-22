// Aplica a aparência guardada no aparelho antes da primeira pintura, para a tela não piscar na cor errada.
// Repete a conta de normalizeAppearance, isDarkMode e applyAppearance (src/lib/appearance.ts): mudou lá, muda aqui.
// Fica fora do pacote do app porque o CSP (script-src 'self') não deixa script embutido no HTML.
;(function () {
  var palette = 'cobre'
  var mode = 'auto'
  try {
    var saved = JSON.parse(window.localStorage.getItem('moneylens:aparencia'))
    if (saved && typeof saved === 'object') {
      if (saved.palette === 'cobre' || saved.palette === 'lente' || saved.palette === 'pb') palette = saved.palette
      if (saved.theme_mode === 'claro' || saved.theme_mode === 'escuro' || saved.theme_mode === 'auto') {
        mode = saved.theme_mode
      }
    }
  } catch (error) {
    palette = 'cobre'
    mode = 'auto'
  }
  var prefersDark = false
  try {
    prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch (error) {
    prefersDark = false
  }
  try {
    var dark = mode === 'escuro' || (mode === 'auto' && prefersDark)
    var root = document.documentElement
    root.setAttribute('data-palette', palette)
    if (dark) root.classList.add('dark')
    else root.classList.remove('dark')
    root.style.colorScheme = dark ? 'dark' : 'light'
  } catch (error) {
    // Sem como mexer no <html>: o app aplica a aparência quando carregar.
  }
})()
