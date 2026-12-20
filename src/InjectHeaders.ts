const s = document.createElement('script');
const scriptpath = chrome?.runtime?.getURL('assets/UDAHeaders.js');
s.src = scriptpath;
s.onload = function () {};
(document.head || document.documentElement).appendChild(s);
