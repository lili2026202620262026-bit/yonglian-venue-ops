'use strict';

// Single-stroke symbols shared by all screens.
const paths = {
  theatre:'M2 5h20v3H2zM3 8v12h4l-2-6q5-1 5-6m11 0v12h-4l2-6q-5-1-5-6M3 14h2m14 0h2M2 20h20',
  spark:'M10 4Q11 13 20 14Q11 15 10 23Q9 15 1 14Q9 13 10 4ZM19 1Q19 6 24 6Q19 6 19 11Q19 6 14 6Q19 6 19 1Z',
  home:'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  materials:'M3 7 12 2l9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5v4',
  workers:'M14 6l4-4a6 6 0 0 0-7.8 7.8l-7.4 7.4a2.8 2.8 0 1 0 4 4l7.4-7.4A6 6 0 0 0 22 6l-4 4z',
  camera:'M3 6h4l2-3h6l2 3h4v14H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  album:'M3 4h18v16H3zM3 16l5-5 5 5 4-4 4 4M16 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
  bell:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0M12 2v2',
  warn:'M10 4 2 18q-1 2 1 2h18q2 0 1-2L14 4q-2-3-4 0ZM12 9v4m0 3v.1',
  timer:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0ZM12 6v6l4 2',
  money:'M3 5h18v14H3zM9 9l3 3 3-3M9 12h6m-3 0v4',
  truck:'M3 17V6h12v11H8m7-8h4l3 4v4h-2M8 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm12 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  me:'M17 7a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM3 21c0-9 18-9 18 0Z',
  plus:'M5 12h14M12 5v14', minus:'M5 12h14', close:'M5 5l14 14M19 5 5 19',
  next:'M9 5l7 7-7 7', back:'M15 5l-7 7 7 7', arrow:'M3 12h17m-7-7 7 7-7 7',
  list:'M7 4H5a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-2M8 2h8v4H8zM8 11h8m-8 5h5',
  check:'M4 12l5 5L20 6', review:'M7 4H5a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-2M8 2h8v4H8zM8 13l3 3 5-5',
  pin:'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0Zm-4 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  date:'M3 5h18v16H3zM3 10h18M8 3v4m8-4v4',
  star:'M12 2l3 6.5 7 .8-5.2 5 1.5 7L12 18l-6.3 3.3 1.5-7-5.2-5 7-.8z',
  sync:'M21 10a9 9 0 0 0-15.5-4L3 9M3 3v6h6m-6 5a9 9 0 0 0 15.5 4l2.5-3m0 6v-6h-6',
  search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2.2 5.6L21 21',
  edit:'M14 5l5 5M4 15 16 3a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20l-6 1z',
  phone:'M6 2H4Q2 2 2 5c0 9 8 17 17 17q3 0 3-2v-3l-6-3-2 3c-3-1-6-4-7-7l3-2-2-6z',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  eye:'M2 12q10-15 20 0-10 15-20 0Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  hidden:'M3 3l18 18M8 5Q16 2 22 12l-3 4M4 8l-2 4q6 10 15 7M9 9a4 4 0 0 0 6 6',
  stock:'M3 13v7h18v-7M12 3v12m-5-5 5 5 5-5',
  log:'M3 6v5h5M3 11a9 9 0 1 1 2 7M12 7v5l3 2',
  switch:'M3 8h17l-5-5m6 13H4l5 5', cart:'M3 8h18l-2 13H5zM8 9V6a4 4 0 0 1 8 0v3',
  empty:'M3 14l4-10h10l4 10v6H3zM3 14h6q3 5 6 0h6',
  server:'M3 4h18v6H3zM3 14h18v6H3zM7 7h1m-1 10h1',
  sport:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0ZM5 5l14 14M5 19 19 5M2 10q12 0 12 12M10 2q0 12 12 12',
};
function icon(name, size=20, fill=false) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill?'currentColor':'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

function brand(size=32) {
  return `<img src="../logo.svg" width="${size}" height="${size}" alt="">`;
}
