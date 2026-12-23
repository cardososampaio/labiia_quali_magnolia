// Search in the manual's headings. The page brings the index (indice.js)
// and its own words, so one script serves the three languages.
(function () {
  var input = document.getElementById('busca-manual')
  var lista = document.getElementById('resultados-busca')
  if (!input || !lista || typeof INDICE_MANUAL === 'undefined') return
  function normalizar(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() }
  input.addEventListener('input', function () {
    var q = normalizar(input.value.trim())
    lista.textContent = ''
    if (q.length < 2) return
    var achados = INDICE_MANUAL.filter(function (item) { return normalizar(item.titulo + ' ' + item.capitulo).indexOf(q) > -1 }).slice(0, 10)
    achados.forEach(function (item) {
      var li = document.createElement('li')
      var a = document.createElement('a')
      a.href = item.href
      a.textContent = item.titulo
      var onde = document.createElement('span')
      onde.className = 'onde'
      onde.textContent = item.capitulo
      a.appendChild(onde)
      li.appendChild(a)
      lista.appendChild(li)
    })
    if (!achados.length) {
      var li = document.createElement('li')
      li.textContent = input.getAttribute('data-nada')
      li.style.cssText = 'padding:10px 2px;font-size:15px;color:var(--tinta-suave)'
      lista.appendChild(li)
    }
  })
  var detalhes = document.querySelector('.sumario details')
  if (detalhes && window.matchMedia('(max-width:1023px)').matches) detalhes.removeAttribute('open')
})()

// The video only loads after a click, so the page sends nothing to YouTube
// before that.
document.querySelectorAll('[data-video-tutorial]').forEach(function (fachada) {
  fachada.addEventListener('click', function () {
    var quadro = document.createElement('div')
    quadro.className = 'video-quadro'
    var player = document.createElement('iframe')
    player.src = 'https://www.youtube-nocookie.com/embed/' + fachada.getAttribute('data-video-tutorial') + '?autoplay=1&rel=0'
    player.title = fachada.getAttribute('aria-label')
    player.allow = 'accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen'
    player.allowFullscreen = true
    player.referrerPolicy = 'strict-origin-when-cross-origin'
    quadro.appendChild(player)
    fachada.replaceWith(quadro)
    player.focus()
  })
})
