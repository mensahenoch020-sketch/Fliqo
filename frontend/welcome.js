const slides = [
  ['Gift cards to naira', 'Choose your card and see what it’s worth before you sell.', ['apple','amazon','steam']],
  ['Find your rate', 'Compare physical cards and e-codes by country and amount.', ['nike','google-play','xbox']],
  ['Track every trade', 'Follow your trade in Activity and see approved credits in your wallet.', ['spotify','netflix','playstation']]
];
const welcome = $('welcome');
let currentSlide = 0;
const dots = slides.map((slide,index)=>{
  const dot=document.createElement('button');
  dot.setAttribute('aria-label',slide[0]);
  dot.onclick=()=>renderSlide(index);
  $('progress').append(dot);
  return dot;
});
function renderSlide(index){
  currentSlide=Math.max(0,Math.min(index,slides.length-1));
  const [title,copy,cards]=slides[currentSlide];
  const stack=welcome.querySelector('.art-stack');
  stack.replaceChildren(...cards.map(brand=>{
    const image=new Image();
    image.alt='';
    image.src='/assets/brands/products/'+brand+'.webp';
    return image;
  }));
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
    stack.animate([{opacity:0,transform:'translateY(16px) scale(.94)'},{opacity:1,transform:'none'}],{duration:360,easing:'ease-out'});
  dots.forEach((dot,i)=>dot.setAttribute('aria-current',String(i===currentSlide)));
  $('welcome-title').textContent=title;
  $('welcome-copy').textContent=copy;
  $('next-slide').textContent=currentSlide===slides.length-1?'Create account':'Continue';
}
function closeIntro(register){
  welcome.close();
  writePreference('localStorage','fliqo-welcome','seen');
  setAuthMode(register);
  $('auth').scrollIntoView({block:'nearest'});
}
if(!token && !readPreference('localStorage','fliqo-welcome') && entry.get('mode')!=='login'){
  renderSlide(0);
  const splash = $('brand-start');
  const openIntro = () => {
    if (!welcome.open && !token && !readPreference('localStorage','fliqo-welcome')) welcome.showModal();
  };
  if (!splash || getComputedStyle(splash).display === 'none') openIntro();
  else {
    splash.addEventListener('animationend', event => {
      if (event.target === splash) openIntro();
    });
    setTimeout(openIntro, 1100);
  }
}
$('skip').onclick=()=>closeIntro(signingUp);
$('returning').onclick=()=>closeIntro(false);
$('next-slide').onclick=()=>currentSlide===slides.length-1?closeIntro(true):renderSlide(currentSlide+1);
welcome.oncancel=()=>closeIntro(signingUp);
welcome.onkeydown=e=>{
  if(e.key==='ArrowRight')renderSlide(currentSlide+1);
  if(e.key==='ArrowLeft')renderSlide(currentSlide-1);
};
let start;
welcome.ontouchstart=e=>{start=e.touches[0]};
welcome.ontouchend=e=>{
  if(!start)return;
  const dx=start.clientX-e.changedTouches[0].clientX;
  const dy=start.clientY-e.changedTouches[0].clientY;
  if(Math.abs(dx)>Math.max(48,Math.abs(dy)))renderSlide(currentSlide+Math.sign(dx));
  start=null;
};
