const base='<path d="M11 50h42l3 7H8zM15 45h34l4 5H11z"/>'
const designs={
 p:'<path d="M19 45c6-8 8-13 8-18a10 10 0 1 1 10 0c0 5 2 10 8 18z"/>',
 r:'<path d="M16 45l3-20-6-5V9h9v7h6V9h8v7h6V9h9v11l-6 5 3 20zM19 25h26M17 40h30"/>',
 b:'<circle cx="32" cy="8" r="4"/><path d="M22 36Q9 26 32 12q23 14 10 24l6 9H16zM22 36h20M26 18l10 12"/>',
 n:'<path d="M16 45q2-8 15-16l-2-6-8 10-9 2-4-6 13-16 1-7 8 5 8-3-1 6q15 6 15 31zM35 19q10 8 8 21"/><circle cx="22" cy="21" r="1.8" fill="currentColor"/>',
 q:'<path d="M19 38L9 15l14 11 9-16 9 16 14-11-10 23 3 7H16zM19 38q13-5 26 0"/><circle cx="9" cy="13" r="3"/><circle cx="55" cy="13" r="3"/><circle cx="32" cy="8" r="3"/>',
 k:'<path d="M32 5v14M26 10h12M21 37C-1 14 25 13 32 25c7-12 33-11 11 12l4 8H17zM21 37q11-5 22 0M32 25v9"/>'
}
export function icon(type,side){
 const white=side==='w'
 return '<svg aria-hidden="true" viewBox="0 0 64 64" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.3" stroke="'+(white?'#192e33':'#0c1c20')+'" fill="'+(white?'#fffbee':'#273d42')+'" style="color:'+(white?'#172b31':'#fffbee')+'">'+designs[type]+base+(white?'':'<path d="M17 49h30" stroke="#75918f" stroke-width="1.5"/>')+'</svg>'
}
