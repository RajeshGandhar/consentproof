# Interview notes (Hinglish)

## Yeh kaam kaise karta hai

Banner pe "Reject" dabane se browser ka tracking ruk sakta hai. Par server, queue aur retry ka kya? Wahan se bhi data Meta ya Google ko jaata hai, aur
browser ko pata bhi nahi chalta. ConsentProof yahi pakadta hai.

1. Hum ek nakli insaan banate hain. Uska naam, email aur phone unique hota hai.
2. Playwright us insaan ki tarah shop use karta hai: accept, reject, withdraw, erasure waghera.
3. Browser aur server, dono ka saara outgoing traffic ek hi proxy se guzarta hai. Asli vendor tak kuch nahi jaata. Local fake jawab deta hai.
4. Har request me us insaan ko dhoondte hain: raw, hash, base64, gzip, sirf aakhri kuch digits, sab.
5. Withdraw wali request bhi usi proxy se jaati hai. Isliye pata hai ki kaunsi request uske pehle shuru hui, beech me, ya baad me.
6. Baad wali request, jiski permission nahi thi, finding ban jaati hai. Saath me proof aur kanoon ka section bhi dikhta hai.

## Paanch sabse mushkil decisions

**1. "Withdrawal ke baad" ka matlab kya hai?**
Sirf time dekhna galat hai. Ho sakta hai request pehle se raste me ho. Isliye teen phase rakhe: before, overlap, after. App ne withdrawal *confirm* kiya, uske 50 ms
baad jo request *shuru* hui, sirf wahi "after" hai. Overlap ko list karte hain par finding nahi bolte.

**2. Hash ke andar insaan ko kaise pehchane?**
Simple SHA-256 ke liye har form ka digest pehle se bana lete hain. Par keyed hash (HMAC) ko koi list nahi pakad sakti. Trick: agar ek request me email ka hash aur ek ajeeb id
saath me aaye, aur woh id kisi aur insaan ke saath kabhi nahi aayi, toh woh id usi insaan ki hai. Baad me sirf id aaye, tab bhi pakad lete hain.

**3. App ka code badle bina server ka traffic kaise pakde?**
Bahut saare client `HTTPS_PROXY` ko ignore karte hain. Isliye Node aur Python process me environment variable se ek chhota guard load hota hai. Woh socket level pe connection ko
proxy ki taraf mod deta hai. App ki ek bhi file nahi badalti.

**4. "Kuch bahar nahi gaya" kaise prove kare?**
Bol dena kaafi nahi hai. Har run me hum jaan-boojh kar bahar jaane ki koshish karte hain (canary). Agar canary nahi pakda gaya, toh run ka result maante hi nahi, exit code 2 aata hai.
Upar se operating system se bhi poochte hain ki koi bahar ka connection khula kya, aur us check ka apna canary bhi hai.

**5. Kisi ne yeh pehle bana liya ho toh?**
Haan, isi naam ka ek project browser wala hissa karta hai. Humne README me saaf likha, aur apna project us gap pe le gaye jo unhone khud likha tha: server-to-server sharing.

## Das sawaal jo interviewer poochega

**1. False positive kaise roke?** 50 clean runs, har baar naye log. Aur har clean run me yeh bhi check hota hai ki allowed traffic dikha, kyunki andha tool bhi "0 findings" bolega.

**2. Faults bhi tumhare, detector bhi tumhara. Yeh cheating nahi?** Risk hai, aur README me likha hai. Isliye encoding ke test Python ki standard library se bane, detector fault list kabhi
nahi padhta (iska test hai), aur do bahar ke apps pe bhi chalaya. Sabse accha next step: faults koi aur likhe.

**3. Queue wala fault browser tools ko kyun nahi dikhta?** Request worker process se jaati hai. Browser us waqt band bhi ho sakta hai.

**4. Retry wala case kaise banaya?** Fake vendor ko bolte hain ki pehli request pe 503 de. App retry schedule karti hai, beech me insaan withdraw karta hai, phir retry aati hai.
Agar withdraw late ho gaya, toh scenario khud bolta hai "inconclusive" aur poora run dobara hota hai.

**5. Goodbye event kya hai?** Withdraw karte hi app Mixpanel ko "Consent Withdrawn" bhej deti hai. Yeh overlap me aata hai, toh timing se prove nahi hota. Par agar do logon ke
saath yeh event *sirf* withdrawal ke time aaye aur kabhi nahi, toh withdrawal hi uska kaaran hai.

**6. HTTPS kaise padh lete ho?** Har run ka apna temporary certificate authority hai. Sirf test process us pe trust karta hai, environment variable se. System me kuch install nahi hota.

**7. Kanoon "reasonable time" bolta hai. Tum 50 ms pe finding kyun dete ho?** 50 ms sirf order prove karne ke liye hai, kanoon ki limit nahi. Report batati hai kitne second baad gaya. Faisla insaan karega.

**8. Erasure ke baad data database me rakha toh?** Rule 8(3) kuch records ek saal rakhne ko bolta hai. Isliye storage pe finding nahi dete. Sirf yeh dekhte hain ki dobara bheja toh nahi, aur
processor ko delete karne bola ya nahi.

**9. Kya nahi pakdega?** Salted hash jo kabhi pehchane hue data ke saath na aaye, encryption, WebSocket ka content, aur jo page scenario me khula hi nahi. Go ya Java app proxy setting maane tabhi record hogi.

**10. Sabse mushkil bug?** Windows pe naya process banane me 4 second lag rahe the, aur Node ruk jaata tha, toh proxy bhi freeze. CPU profile se pata chala. Process start ko worker thread me daala. Phir ek
naya bug: do process saath me bane toh ek ne doosre ka pipe pakad liya aur "close" event aaya hi nahi. Isliye ab "exit" event sunte hain.

**Bonus: tool ne koi asli bug pakda?** Haan, hamari apni demo shop me. Database lock tha, withdrawal save nahi hua, server ne 500 diya, par page ne phir bhi "Withdrawn" bol diya. Worker data bhejta
raha. Yeh fault humne nahi daala tha. 50 clean runs dobara chalane se hi mila, isliye repeat testing zaroori hai.

**Bonus 2: doosre computer pe chalaya toh kya hua?** Pehle sab kuch sirf Windows pe chala tha. Review me Linux pe chalaya toh check 5 fail ho gaya. Linux pe tool apna test connection apne hi
process ke ek listener se karta hai, aur us connection ka doosra sira "bahar ka connection" gin liya gaya. Matlab Linux pe har run galat tareeke se "bharosa nahi kar sakte" bolta. Fix chhota tha: tool
ab apne test connection ko dono siron se pehchanta hai, aur iska test hai. Seekh: jo code kabhi chala hi nahi, usko "kaam karta hai" mat bolo.

## Demo me live badalne wali teen cheezein

1. **Fault on karo:** `node bin/consentproof.mjs run demo-shop/consentproof.config.mjs --env FAULTS=F02 --out out`. Report me worker ki request dikhao. Phir bina fault ke chalao: 0 findings.
2. **Ek check hatao:** [demo-shop/worker.mjs](demo-shop/worker.mjs) ke `crm_sync` me `if (allowed(u).marketing)` ko `if (!u.erased)` kar do. Worker ko dobara build nahi karna padta.
   Tool CleverTap wali finding dega: withdrawal ke baad bhi CRM me data gaya. Yeh galti fault list me nahi hai, live banayi hui hai.
3. **Notice badlo:** [demo-shop/consentproof.config.mjs](demo-shop/consentproof.config.mjs) ke `recipients` me se `Resend` hata do. Ab order email bhi "notice me nahi likha" wali finding banega. Isse dikhta hai ki verdict
   notice pe depend karta hai, sirf vendor ke naam pe nahi.
