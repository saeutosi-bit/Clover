'use strict'
// 10 families, each with a distinct native palette and nine alternate colorways.
const scenes = [
  ['Северное сияние', 'aurora', 163],
  ['Сакура', 'sakura', 334],
  ['Лесная роса', 'clover', 91],
  ['Орбита', 'orbit', 294],
  ['Шёлк', '', 225],
  ['Соты', '', 34],
  ['Прибой', '', 187],
  ['Дюны', '', 14],
  ['Полярная ночь', '', 252],
  ['Туман', '', 140]
]
const shades = ['Оригинал','Океан','Ирис','Фуксия','Коралл','Мёд','Лайм','Нефрит','Пастель','Графит']
const hues = [0,202,265,321,7,43,80,150,240,212]
const themes = []
for(let family=0;family<scenes.length;family++){
  const [name,file,base]=scenes[family]
  for(let variant=0;variant<10;variant++){
    const hue=variant===0?base:hues[variant]
    const delta=variant===0?0:((hue-base+540)%360-180)
    const sat=variant===9?8:variant===8?44:72
    const light=variant===8?79:66
    const color=(offset, brightness, strength=1)=>'hsl('+((hue+offset+360)%360)+','+Math.round(sat*strength)+'%,'+brightness+'%)'
    const a=color(-26,61),b=color(27,30),c=color(0,12,.7),d=color(-5,21),e=color(52,54)
    let paint=''
    switch(family){
      case 4:paint=`repeating-radial-gradient(ellipse at 116% 154%,transparent 0 3%,#ffffff0d 3.2%, transparent 3.4% 5%),radial-gradient(ellipse at 90% 100%,${a},transparent 61%),linear-gradient(130deg,${e},${c} 34%,${b} 75%)`;break
      case 5:paint=`linear-gradient(30deg,${d} 12%,transparent 12.5%,transparent 87%,${d} 87.5%) 0 0/90px 156px,linear-gradient(150deg,${d} 12%,transparent 12.5%,transparent 87%,${d} 87.5%) 0 0/90px 156px,linear-gradient(30deg,${d} 12%,transparent 12.5%,transparent 87%,${d} 87.5%) 45px 78px/90px 156px,linear-gradient(150deg,${d} 12%,transparent 12.5%,transparent 87%,${d} 87.5%) 45px 78px/90px 156px,linear-gradient(60deg,#ffffff0d 25%,transparent 25.5%,transparent 75%,#ffffff0d 75%) 0 0/90px 156px,linear-gradient(125deg,${b},${c},${a})`;break
      case 6:paint=`radial-gradient(ellipse 85% 43% at 0% 115%,${c} 98%,transparent 98.4%),radial-gradient(ellipse 90% 48% at 98% 109%,${d} 97%,transparent 97.4%),radial-gradient(ellipse 85% 58% at 18% 110%,${a} 97%,transparent 97.4%),linear-gradient(162deg,${c},${b} 60%,${e})`;break
      case 7:paint=`radial-gradient(ellipse 83% 56% at 87% 124%,${c} 96%,transparent 96.2%),radial-gradient(ellipse 100% 74% at 5% 124%,${d} 95%,transparent 95.25%),radial-gradient(ellipse 80% 70% at 106% 100%,${b} 97%,transparent 97.4%),radial-gradient(circle at 23% 30%,#ffedcd 0 7%,transparent 7.15%),linear-gradient(180deg,${e},${a},${b})`;break
      case 8:paint=`radial-gradient(1.5px 1.5px at 40% 40%,#fffb,transparent) 0 0/87px 92px,radial-gradient(1px 1px at 10% 12%,#fffa,transparent) 0 0/49px 44px,radial-gradient(ellipse at 20% 140%,${a},transparent 62%),radial-gradient(ellipse at 105% -13%,${b},transparent 60%),${c}`;break
      case 9:paint=`radial-gradient(ellipse at 19% 23%,${a},transparent 60%),radial-gradient(ellipse at 76% 93%,${e},transparent 57%),linear-gradient(140deg,${b},${c})`;break
    }
    const bg=(small)=>file?`url(${file}${small?'-sm':''}.jpg) center/cover no-repeat`:paint
    const filter=!file||variant===0?'none':variant===9?'grayscale(.95)':variant===8?'saturate(.6) brightness(1.22) hue-rotate('+delta+'deg)':'hue-rotate('+delta+'deg) saturate(1.12)'
    themes.push({id:themes.length,family,hue,sat,name:name+(variant?' · '+shades[variant]:''),accent:color(0,light),background:bg(false),thumb:bg(true),filter})
  }
}
