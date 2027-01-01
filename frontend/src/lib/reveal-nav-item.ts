export function revealNavItem(button: HTMLElement | null) {
	const nav = button?.parentElement;
	if (!button || !nav || nav.scrollWidth <= nav.clientWidth) return;

	const item = button.getBoundingClientRect();
	const bounds = nav.getBoundingClientRect();
	if (item.left < bounds.left || item.right > bounds.right) {
		nav.scrollLeft += item.left - bounds.left - (bounds.width - item.width) / 2;
	}
}
