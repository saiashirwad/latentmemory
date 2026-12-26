// All outlines use the coordinates of lakeshore.webp. Extract once at native
// resolution so that the brush strokes and edge lighting match the far bank.
export function undergrowth(image) {
  function cut(x, y, width, height, outline, stems = '') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.save()
    ctx.translate(-x, -y)
    ctx.clip(new Path2D(outline))
    ctx.drawImage(image, 0, 0)
    if (stems) {
      // Cool blue water and deep gaps between fronds must stay transparent.
      // Keep the warm, near-white flower heads and fine moonlit edges.
      const pixels = ctx.getImageData(0, 0, width, height)
      const rgba = pixels.data
      for (let i = 0; i < rgba.length; i += 4) {
        const green = rgba[i + 1] - rgba[i + 2]
        const warmth = (rgba[i] - 25) * 0.5
        rgba[i + 3] *= Math.max(0, Math.min(1, Math.max(green - 4, warmth) / 14))
      }
      ctx.putImageData(pixels, 0, 0)
      // Recover stems that are almost as dark as the background.
      ctx.globalCompositeOperation = 'destination-over'
      ctx.lineWidth = 2.3
      ctx.strokeStyle = '#163e2d'
      ctx.stroke(new Path2D(stems))
    }
    ctx.restore()
    return canvas
  }

  const stone = [
    cut(84, 691, 253, 150,
      'M89 734Q118 706 163 697Q215 682 251 705C305 728 325 743 336 806Q325 833 253 840Q215 846 176 830Q147 827 130 809Q109 802 112 786L94 774Q98 759 89 734Z'),
    cut(142, 836, 290, 151,
      'M151 892Q162 864 226 846Q273 828 326 844Q367 855 385 876Q421 906 430 953Q387 990 282 981Q254 982 240 962L210 958Q183 926 172 928L151 892Z'),
    cut(792, 707, 209, 84,
      'M793 765Q810 736 861 727Q918 706 946 708Q987 722 999 762Q967 793 902 787Q814 783 793 765Z'),
    cut(611, 660, 136, 65,
      'M612 688Q637 669 677 662Q704 656 737 686Q744 693 746 705L729 720Q698 730 643 710Q611 707 612 688Z'),
  ]
  // Preserve the lit ridge and feather only the moss where each stone
  // disappears into the dark soil.
  for (const rock of stone) {
    const ctx = rock.getContext('2d')
    ctx.save()
    ctx.globalCompositeOperation = 'destination-in'
    const edge = ctx.createLinearGradient(0, 0, 0, rock.height)
    edge.addColorStop(0.58, '#000')
    edge.addColorStop(1, '#0000')
    ctx.fillStyle = edge
    ctx.fillRect(0, 0, rock.width, rock.height)
    const side = ctx.createLinearGradient(0, 0, rock.width, 0)
    side.addColorStop(0, '#0000')
    side.addColorStop(0.14, '#000')
    side.addColorStop(0.94, '#000')
    side.addColorStop(1, '#0000')
    ctx.fillStyle = side
    ctx.fillRect(0, 0, rock.width, rock.height)
    ctx.restore()
  }
  const pebbles = [
    cut(867, 913, 75, 29, 'M868 931Q870 922 888 919Q907 910 926 918L939 933L908 940Z'),
    cut(984, 967, 79, 33, 'M986 991Q990 978 1017 971Q1049 964 1060 991Q1035 1003 986 991Z'),
    cut(766, 838, 49, 19, 'M768 849Q796 829 812 852Q792 859 768 849Z'),
    cut(444, 921, 55, 27, 'M448 933Q454 919 477 924Q492 927 497 944Q470 947 448 933Z'),
  ]
  const fern = cut(0, 528, 263, 145,
    'M1 607Q24 577 89 606L64 558L90 555L119 584L110 536L135 551L142 568L158 567L171 574Q252 535 262 606L242 635L162 628L138 673L124 667L94 624Z',
    'M134 671Q134 594 95 559M134 670Q126 619 74 605M134 670Q157 572 211 570M134 670Q156 610 198 609')
  const leaves = cut(50, 731, 182, 146,
    'M51 766L60 732L125 731L152 756L163 770L171 764L170 749L215 773L205 793L231 809L222 839L181 819L143 876L119 838L103 810L83 789L99 773Z',
    'M143 876Q132 819 96 754M143 876Q137 818 125 776M143 876Q151 809 181 780M143 876Q162 823 197 806')
  const willow = cut(1368, 727, 168, 238,
    'M1369 862L1392 831L1437 832L1399 793L1390 753L1421 747L1430 727L1472 728L1463 783L1487 766L1521 764L1519 829L1499 843L1535 852L1523 911L1481 964L1450 935L1399 876Z',
    'M1476 964Q1446 801 1448 754M1469 930Q1448 878 1429 851M1475 952Q1475 871 1512 862M1463 915L1409 902')
  const blossom = cut(1293, 789, 130, 166,
    'M1294 822L1297 797L1338 789L1362 799L1355 815L1372 823L1364 860L1405 878L1394 894L1420 950L1402 951L1360 882L1336 904L1347 858L1298 861L1313 843L1335 825Z',
    'M1415 952Q1360 853 1332 808')

  // Group a few related plants into each clump. Silhouettes branch at
  // different heights and have a soft contact shadow where they meet the verge.
  function bunch(width, height, layers) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.save()
    ctx.translate(width / 2, height)
    const soil = ctx.createRadialGradient(0, -39, 0, 0, -39, 39)
    soil.addColorStop(0, '#042520')
    soil.addColorStop(1, '#04252000')
    ctx.fillStyle = soil
    ctx.save()
    ctx.scale(width / 85, height / 170)
    ctx.fillRect(-58, -80, 116, 80)
    ctx.restore()
    for (const [sprite, x, y, scale] of layers) {
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(scale, Math.abs(scale))
      ctx.drawImage(sprite, -sprite.width / 2, -sprite.height)
      ctx.restore()
    }
    ctx.restore()
    return canvas
  }

  // Arching blades in the same three tones as the moonlit tufts along the bank.
  function tuft(seed) {
    const canvas = document.createElement('canvas')
    canvas.width = 146
    canvas.height = 108
    const ctx = canvas.getContext('2d')
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    ctx.translate(73, 108)
    const lean = (seed % 13) - 6
    ctx.lineWidth = 0.65
    ctx.strokeStyle = '#0c261fbb'
    for (let i = 0; i < 38; i++) {
      const side = i % 2 ? -1 : 1
      const spread = random() ** 1.33
      const h = (1 - 0.71 * spread) * (69 + random() * 37) * (1 - i / 55)
      const x = side * (1 + 64 * spread) + lean
      const root = side * (spread * 20 + random() * 23 - 13)
      const bend = -h * (1 + 0.78 * spread)
      const blade = ctx.createLinearGradient(root, 0, x, -h)
      blade.addColorStop(0, '#082720')
      blade.addColorStop(0.62, random() < 0.52 ? '#225032' : '#42652d')
      blade.addColorStop(1, random() < 0.65 ? '#759441' : '#adc563')
      ctx.beginPath()
      ctx.moveTo(root, -random() * 9)
      const control = root + side * (0.24 * spread * 64 + random() * 8 - 3)
      ctx.quadraticCurveTo(control, bend, x, -h)
      ctx.quadraticCurveTo(control + side * 6.5, bend + 3, root + side * 1.2, -3)
      ctx.fillStyle = blade
      ctx.fill()
      ctx.stroke()
    }
    return bunch(146, 108, [[canvas, 0, 0, 1]])
  }
  const grass = [tuft(341), tuft(89), tuft(23), tuft(137)]
  const shrubs = [
    bunch(268, 171, [[fern, 0, -26, 1], [leaves, -18, 0, -0.62], [grass[2], 51, 0, 0.58]]),
    bunch(239, 178, [[leaves, -28, -32, 1], [leaves, 47, -12, -0.78], [fern, -3, 0, 0.8]]),
    bunch(290, 264, [[willow, 57, -26, 1], [leaves, -46, -54, 1], [fern, -2, -3, -1.04], [grass[0], 14, 0, 0.62]]),
    bunch(230, 190, [[blossom, -48, -24, 1], [willow, 49, -15, -0.72], [leaves, -13, -5, -0.93], [grass[1], 29, 0, 0.85]]),
  ]
  // Break up the contact edge with overlapping leaves. These are baked
  // into each boulder so the moss and the rock move as a single object.
  const rocks = [
    bunch(309, 175, [[stone[0], 0, -24, 1], [fern, -70, 0, 0.64], [grass[3], -14, -4, 0.6], [grass[0], 82, 0, 0.94]]),
    bunch(336, 180, [[stone[1], 0, -29, 1], [fern, -74, -2, 0.70], [leaves, 81, -3, 0.74]]),
    bunch(245, 107, [[stone[2], 0, -17, 1], [grass[2], -76, 0, 0.63], [fern, 39, 0, -0.59]]),
    bunch(170, 82, [[stone[3], 0, -17, 1], [grass[3], 48, 0, 0.49], [grass[1], -40, -1, -0.61]]),
  ]
  const flowers = bunch(280, 252, [
    [willow, 54, -8, 0.98], [blossom, -37, -42, 1.25], [blossom, 61, -41, -0.78],
    [leaves, -45, -6, -0.95], [grass[3], 12, 0, 1.06], [fern, 53, 0, -0.61],
  ])
  return { grass, shrubs, rocks, pebbles, flowers }
}
