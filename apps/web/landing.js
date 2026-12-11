const toggle = document.querySelector('.menu-toggle');
const navigation = document.querySelector('#site-navigation');

function closeMenu() {
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-label', 'Open menu');
}

toggle.addEventListener('click', () => {
  if (toggle.getAttribute('aria-expanded') === 'true') closeMenu();
  else {
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', 'Close menu');
  }
});
navigation.addEventListener('click', event => {
  if (event.target.closest('a')) closeMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
    closeMenu();
    toggle.focus();
  }
});

if (location.pathname === '/landing' || location.pathname === '/landing.html') {
  for (const link of document.querySelectorAll('[data-dashboard]')) {
    link.href = link.dataset.dashboard;
  }
} else if (location.hash.startsWith('#/')) {
  location.replace('./dashboard.html' + location.hash);
}
