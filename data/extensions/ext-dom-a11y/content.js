window.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('button, input, select, a').forEach((el, i) => {
    if (!el.getAttribute('data-prism-a11y')) el.setAttribute('data-prism-a11y', 'node-' + i);
  });
});