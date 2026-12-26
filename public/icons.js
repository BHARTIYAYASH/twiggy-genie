const paths = {
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Zm-2 6 6 6',
  calendar: 'M4 5h16v16H4z M8 3v4M16 3v4M4 10h16M8 14h2m4 0h2m-8 3h2',
  chart: 'M4 4v16h16M8 15v-3m5 3V5m5 10V8',
  check: 'M4 12l5 5L20 6',
  clock: 'M12 7v5l4 2M21.5 12A9.5 9.5 0 1 1 2.5 12a9.5 9.5 0 0 1 19 0Z',
  lock: 'M5 11h14v10H5z M8 11V7a4 4 0 1 1 8 0v4m-4 4v2',
  group: 'M12 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 20v-2a6 4 0 0 1 12 0v2m3-6q5 0 5 5M16 4a4 4 0 0 1 0 8',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',

  brand: 'M11 2c0 7-3 10-10 10 7 0 10 3 10 10 0-7 3-10 10-10-7 0-10-3-10-10Z M20 1v6m-3-3h6',
  pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  down: 'm6 9 6 6 6-6',
  history: 'M3 11a9 9 0 1 1 2.3 7M3 5v6h6m3-4v5l3 2',
  bag: 'M5 7h14l2 14H3L5 7Zm3 2V6a4 4 0 0 1 8 0v3',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M5 21v-2a7 5 0 0 1 14 0v2',
  wallet: 'M19 7V4L5 5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h16V8H5a2 2 0 0 1-2-2m18 6h-5v4h5',
  sliders:
    'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 1 0 14 0v-1m-7 8v4m-4 0h8',
  up: 'M12 20V4m-7 7 7-7 7 7',
  arrow: 'M5 19 19 5M6 5h13v13',
  spark: 'M9 3c0 7-2 9-8 9 6 0 8 2 8 9 0-7 2-9 8-9-6 0-8-2-8-9ZM19 1v6m-3-3h6m-3 12v5m-2.5-2.5h5',
  shuffle: 'M3 6h2c6 0 8 12 14 12h2m-3-3 3 3-3 3M3 18h2c2 0 4-2 5-4m4-5c2-2 3-3 5-3h2m-3-3 3 3-3 3',
  shield: 'M12 2 4 5v6c0 6 8 11 8 11s8-5 8-11V5Zm-4 9 3 3 5-5',
  close: 'm6 6 12 12M6 18 18 6',
  sound: 'M3 9h4l5-5v16l-5-5H3Zm13-1a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
}
export const icon = (n) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.85" fill="' +
  (n === 'brand' ? 'currentColor' : 'none') +
  '"><path d="' +
  paths[n] +
  '"/></svg>'
