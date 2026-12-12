const slides = [
 ['amazon','Turn cards into naira','Choose your gift card, check its rate and submit it for review.'],
 ['steam','Know your rate','Compare countries and card formats before you sell.'],
 ['apple','Follow every credit','Find your balance on Home and track each trade in Activity.']
];
const welcome = $('welcome');
let currentSlide = 0;
function renderSlide(index) {
 currentSlide = Math.max(0, index);
 if(currentSlide >= slides.length) return closeIntro(true);
 const [brand,title,copy] = slides[currentSlide];
 $('intro-art').querySelector('img').src = '/assets/brands/products/' + brand + '.webp';
 $('progress').textContent = (currentSlide + 1) + ' / ' + slides.length;
 $('welcome-title').textContent = title;
 $('welcome-copy').textContent = copy;
 $('next-slide').textContent = currentSlide === slides.length - 1 ? 'Create account' : 'Next';
}
function closeIntro(register) {
 welcome.close();
 writePreference('localStorage','fliqo-welcome','seen');
 setAuthMode(register);
}
if(!token && !readPreference('localStorage','fliqo-welcome')){
 renderSlide(0);
 welcome.showModal();
}
$('skip').onclick = () => closeIntro(signingUp);
$('returning').onclick = () => closeIntro(false);
$('next-slide').onclick = () => renderSlide(currentSlide + 1);
let startX;
welcome.addEventListener('touchstart',e=>{startX=e.touches[0].clientX},{passive:true});
welcome.addEventListener('touchend',e=>{
 const distance = startX-e.changedTouches[0].clientX;
 if(Math.abs(distance)>55) renderSlide(currentSlide + Math.sign(distance));
});
