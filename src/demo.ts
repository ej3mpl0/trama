const movie = document.querySelector<HTMLVideoElement>('#movie')!
const button = document.querySelector<HTMLButtonElement>('.play')!
const fallback = document.querySelector<HTMLElement>('.fallback')!
const hidePlayButton = () => {
  button.hidden = true
  movie.controls = true
}
const offerDownloads = () => {
  fallback.hidden = false
  hidePlayButton()
}
if (movie.error || movie.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) offerDownloads()
else if (movie.paused && movie.currentTime === 0) {
  // Native controls work without JS. With JS, fetch video bytes only on play.
  movie.controls = false
  button.hidden = false
}
button.addEventListener('click', () => {
  hidePlayButton()
  movie.focus()
  void movie.play().catch(() => {
    if (movie.error || movie.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) offerDownloads()
    else if (movie.paused && !movie.currentTime) button.hidden = false
  })
})
movie.addEventListener('play', hidePlayButton)
movie.addEventListener('error', offerDownloads)
movie.querySelector('source:last-of-type')?.addEventListener('error', offerDownloads)
movie.addEventListener('playing', () => {
  fallback.hidden = true
})
movie.addEventListener('ended', () => {
  button.hidden = false
})
export {}
