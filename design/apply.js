// Runs before the page is drawn, so a dark design never flashes light first.
document.documentElement.dataset.design = localStorage.design ?? ''
