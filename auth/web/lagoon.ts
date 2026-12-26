// A single landscape for every screen. Bake the forest and reflections once
// at build time so the sign-in page has no animation loop or canvas.
export function lagoon() {
  let seed = 761
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const n = (value: number) => Math.round(value * 10) / 10
  const scatter = (count: number, draw: (i: number) => string) => Array.from({length: count}, (_, i) => draw(i)).join('')
  const stars = scatter(240, () => {
    const x = n(1500 * random()), y = n(470 * random())
    const radius = n(.45 + 1.6 * random() ** 3)
    return '<circle cx="'+x+'" cy="'+y+'" r="'+radius+'" opacity="'+n(.2 + random() * .65)+'"/>'
  })
  const water = scatter(250, i => {
    const light = i < 110
    const y = n(random()*168)
    const x = n(light ? 1102 + (random() - .5) * (85 + y * .9) : 680 + random()*734)
    const w = n((light ? 3 : 10) + random() * (light ? 52 : 90))
    return '<path d="M'+(n(x-w/2))+' '+n(595+y)+'h'+w+'" stroke="'+(light?'#cdfdd8':'#66d9b9')+
      '" stroke-width="'+n(.5+2*random())+'" opacity="'+n((light?.7:.3)*random()+.08)+'"/>'
  })
  // Taper branches unevenly on the two sides of each evergreen.
  function fir() {
    let path = 'M0 0'
    for (const side of [1,-1]) {
      const rows = Array.from({length: 20}, (_,i) => {
        const y = 3+i*4.2, w = side*(.5+y*.18)*(.7+.38*random())
        return [[w*.55,y],[w*.74,y+4],[w*.72,y+3],[w,y+8],[w*.62,y+6]]
      }).flat()
      for (const [x,y] of side > 0 ? rows : rows.reverse()) path += ' L'+n(x)+' '+n(y)
    }
    return path+' Z M-1 76h2v24h-2Z'
  }
  function tree(x: number, y: number, height: number) {
    return '<use href="#fir'+Math.floor(random()*4)+'" transform="translate('+n(x)+' '+n(y-height)+') scale('+
      Math.round(height * (.76+.35*random()) * 10)/1000+' '+Math.round(height*10)/1000+')"/>'
  }
  function grove(start: number, end: number, count: number, ground: (x: number) => number, height: number) {
    return scatter(count, i => {
      const x = start+(end-start)*(i+random())/count
      return tree(x,ground(x),height*(.25+.82*random()))
    })
  }
  return  `<svg viewBox="0 0 1500 1000" width="1500" height="1000" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="#05242f"/><stop offset=".36" stop-color="#075359"/><stop offset=".68" stop-color="#29a292"/><stop offset="1" stop-color="#acdfad"/>
    </linearGradient>
    <radialGradient id="glow"><stop stop-color="#d0ffd7" stop-opacity=".74"/><stop offset=".48" stop-color="#7cf7c9" stop-opacity=".22"/><stop offset="1" stop-color="#54d5ac" stop-opacity="0"/></radialGradient>
    <linearGradient id="moon" x2=".2" y2="1"><stop stop-color="#efffd5"/><stop offset="1" stop-color="#a0ffd1"/></linearGradient>
    <linearGradient id="lake" x2="0" y2="1"><stop stop-color="#53cbb0"/><stop offset=".65" stop-color="#147676"/><stop offset="1" stop-color="#044447"/></linearGradient>
    <linearGradient id="trail" x1=".68" y1="0" x2=".3" y2="1"><stop stop-color="#a9e5ad"/><stop offset=".43" stop-color="#45897b"/><stop offset="1" stop-color="#0a4647"/></linearGradient>
    <linearGradient id="grass" x2=".12" y2="1"><stop stop-color="#195a51"/><stop offset="1" stop-color="#03262b"/></linearGradient>
    <linearGradient id="veil"><stop stop-color="#03292e"/><stop offset=".24" stop-color="#03292e" stop-opacity=".96"/><stop offset=".58" stop-color="#03292e" stop-opacity="0"/></linearGradient>
    <path id="spark" d="M0 -12Q1 -1 8 0Q1 1 0 12Q-1 1 -8 0Q-1 -1 0 -12"/>
    ${scatter(4, i => '<path id="fir'+i+'" d="'+fir()+'"/>')}
  </defs>
  <rect width="1500" height="680" fill="url(#sky)"/>
  <circle cx="1102" cy="310" r="456" fill="url(#glow)"/>
  <g fill="#d5ffeb">${stars}
    <use href="#spark" x="879" y="211"/><use href="#spark" x="1288" y="180"/>
    <use href="#spark" transform="translate(977 99) scale(.58)"/><use href="#spark" transform="translate(750 122) scale(.64)"/>
    <use href="#spark" transform="translate(1233 354) scale(.6)"/><use href="#spark" transform="translate(675 342) scale(.56)"/>
  </g>
  <g fill="none" stroke="#c6ffe2" opacity=".18">
    <circle cx="1102" cy="310" r="127"/><circle cx="1102" cy="310" r="152" stroke-opacity=".48"/>
  </g>
  <circle cx="1102" cy="310" r="107" fill="url(#moon)"/>
  <g fill="#60d4ac" opacity=".17">
    <circle cx="1056" cy="282" r="19"/><circle cx="1085" cy="248" r="10"/><circle cx="1160" cy="298" r="16"/>
    <circle cx="1127" cy="355" r="31"/><circle cx="1061" cy="345" r="6"/><circle cx="1183" cy="322" r="6"/>
  </g>
  <g fill="#bdffdc" opacity=".36">
    <path d="M742 316Q822 312 852 301Q897 284 928 301L978 304L921 305L956 309L870 312Z"/>
    <path d="M1083 385Q1177 380 1198 374Q1220 367 1240 374L1323 368L1274 381Z"/>
    <path d="M860 413L943 403L1043 402L963 408Z"/>
  </g>
  <g fill="#10575a">
    <path d="M894 367Q906 367 914 376Q920 365 936 363Q922 369 915 382Q907 373 894 367Z"/>
    <path d="M943 349Q951 348 957 355Q963 347 972 347Q962 351 958 359Q952 353 943 349Z"/>
    <path d="M963 382Q969 382 973 385Q978 380 984 381Q977 383 973 388Z"/>
  </g>
  <path fill="#56aa91" d="M0 408L680 395L759 428L800 416L940 483L1016 458L1040 463L1129 434L1181 449L1314 376L1500 453V608H0Z"/>
  <path fill="#368c80" d="M0 420L630 355L745 424L792 432L867 466L982 504L1045 495L1126 507L1201 476L1244 468L1378 397L1500 368V618H0Z"/>
  <path fill="#247773" d="M0 358Q622 355 731 442T1012 530L1126 565L1236 516L1322 489L1500 430V620H0Z"/>
  <path fill="#175d60" d="M0 365L520 315L666 429L735 466L798 510L936 544L1048 579L1121 589L1208 569L1395 515L1500 461V614H0Z"/>
  <g fill="#105257">
    ${grove(735,1110,155,x=>498+(x-735)*.273,31)}
    ${grove(1140,1500,135,x=>599-(x-1140)*.33,47)}
    <path d="M0 406L735 489L1110 590L1140 590L1500 467V610H0Z"/>
  </g>
  <rect y="593" width="1500" height="320" fill="url(#lake)"/>
  <ellipse cx="1102" cy="592" rx="156" ry="168" fill="url(#glow)" opacity=".65"/>
  <g stroke-linecap="round">${water}</g>
  <g fill="#0a4349">
    <path d="M0 340L558 335L738 488L901 590L1008 615L942 619L715 629H0Z"/>
    ${grove(653,905,80,x=>444+(x-653)*.64,75)}
    ${grove(892,959,30,x=>592+(x-892)*.31,32)}
    <path d="M1500 430L1318 540L1234 601L1168 628L1240 636L1500 645Z"/>
    ${grove(1209,1454,110,x=>621-(x-1209)*.55,60)}
  </g>
  <g fill="#07373b">
    <path d="M0 410L564 387L795 587L884 648L981 682L911 689L727 715H0Z"/>
    ${grove(569,884,79,x=>452+(x-569)*.64,122)}
    ${grove(872,931,16,x=>650+(x-872)*.53,60)}
    <path d="M1500 428L1332 592L1219 665L1154 679L1216 691L1500 719Z"/>
    ${grove(1221,1488,62,x=>674-(x-1221)*.84,105)}
  </g>
  <path fill="#1b6960" d="M0 611L672 567Q787 706 951 723L1058 732L1130 757L1454 668L1500 675V1000H0Z"/>
  <path fill="url(#grass)" d="M0 628L620 575Q853 731 1023 736T1374 677L1500 702V1000H0Z"/>
  <path fill="url(#trail)" d="M749 1000C824 895 1236 842 1127 797C1080 776 919 767 997 746Q1048 734 951 724Q1052 731 1011 745C931 768 1159 765 1196 805C1232 845 1010 910 959 1000Z"/>
  <g transform="translate(-18 0)">
  <g fill="#082e30">
    <path d="M1024 720L1025 730L1013 744L1007 744L1019 726L1017 715Z"/>
    <path d="M1023 715L1031 731L1033 743H1040Q1041 746 1029 746L1025 734L1016 722Z"/>
    <circle cx="1025" cy="693" r="6"/>
  </g>
  <path fill="#ffb06c" d="M1022 691L1031 693L1030 699H1025Z"/>
  <path fill="#ff8d58" d="M1019 694Q1019 684 1027 686Q1032 687 1032 693L1027 692L1026 695Z"/>
  <path fill="#ff9861" d="M1017 696L1028 698L1031 710L1040 715L1038 718L1029 714L1030 722L1012 720Z"/>
  <path fill="#d95a39" d="M1011 696L1025 697L1019 701L1022 721L1014 721Z"/>
  <path fill="#143637" stroke="#eaa760" stroke-width="1.4" d="M1006 716L1009 701Q1011 697 1019 700L1017 719Z"/>
  </g>
  <g fill="#02272b">
    <path d="M0 1000V575Q519 577 766 752Q887 820 1018 821Q822 851 690 1000Z"/>
    ${grove(594,824,38,x=>680+.56*(x-594),196)}
    ${tree(677,739,334)}${tree(753,789,285)}${tree(826,817,192)}${tree(871,828,105)}
    <path d="M1500 1000V601Q1390 705 1324 738L1170 874L1249 858L1019 1000Z"/>
    ${grove(1290,1500,28,x=>802-.42*(x-1290),251)}
    ${tree(1266,858,177)}${tree(1348,780,365)}${tree(1416,770,516)}${tree(1490,755,638)}
  </g>
  <g fill="#aaffc7">${scatter(45, () => '<circle cx="'+n(730+random()*680)+'" cy="'+n(706+random()*245)+'" r="'+n(.6+random()*2.1)+'" opacity="'+n(.3+random()*.7)+'"/>')}</g>
  <rect width="1500" height="1000" fill="url(#veil)"/>
</svg>`
}
