/**
 * الصورة العريضة الرسمية (البنر، وصفحة العمل، والبطاقات). قرار المالك (30 ديسمبر 2026): «الرسمي هو أهم شيء، والفان ثانوي
 * جدًا» و«ما أبي شيء يتسرب». تُبدَّل الصورة ولا يُحذف العمل.
 *
 * صور metahub يرفعها الجمهور، وكان التطبيق يبدأ بها على أنها رسمية. المراجعة بالعين على أشهر 2064 أنمي:
 * metahub ‏61 من 417 غير لائقة أو رسم فان، وTVDB ‏61 من 1272 غير لائقة، وAniList ‏14 من نحو 1800. فالترتيب:
 * TVDB، ثم metahub لما رُوجع وحده، ثم بنر AniList، ثم الغلاف. أنمي لم يُراجَع لا يأخذ صورة من الجمهور أبدًا.
 */
const TVDB = 'https://artworks.thetvdb.com/banners/';
/** أرقام IMDb مضغوطة: أساس 36 بلا «tt». */
const ids = (text) => new Set(text.trim().split(/\s+/).map((v) => parseInt(v, 36)));
const numberOf = (imdb) => Number(String(imdb).slice(2));

/** عمل صورته في metahub غير لائقة أو رسم فان ← بديله الرسمي المفحوص. */
const REPLACED = new Map([
  ['tt15765670', `${TVDB}v4/series/401233/backgrounds/61a07bca4c187.jpg`], // Sono Bisque Doll wa Koi wo Suru
  ['tt2069441', `${TVDB}fanart/original/328399-1.jpg`], // Mirai Nikki
  ['tt4869896', `${TVDB}fanart/original/294002-14.jpg`], // Overlord
  ['tt18311412', `${TVDB}v4/series/416998/backgrounds/63ab4138477ef.jpg`], // NieR
  ['tt0480489', `${TVDB}fanart/original/75941-8.jpg`], // Elfen Lied
  ['tt10635210', `${TVDB}series/368358/backgrounds/62046423.jpg`], // Rikei ga Koi ni Ochita no de Shoumei shitemita.
  ['tt2622982', `${TVDB}v4/series/267441/backgrounds/621c0023ba23c.jpg`], // Hataraku Maou-sama!
  ['tt2703720', `${TVDB}fanart/original/267435-7.jpg`], // Yahari Ore no Seishun Love Come wa Machigatteiru.
  ['tt0948103', `${TVDB}fanart/original/80096-2.jpg`], // Tengen Toppa Gurren Lagann
  ['tt14061838', `${TVDB}v4/series/398193/backgrounds/6143e5fa39086.jpg`], // Sekai Saikou no Ansatsusha, Isekai Kizoku ni Tensei 
  ['tt10431290', `${TVDB}fanart/original/5d1a313693e5e.jpg`], // Arifureta Shokugyou de Sekai Saikyou
  ['tt2321542', `${TVDB}fanart/original/261862-5.jpg`], // Chuunibyou demo Koi ga Shitai!
  ['tt4584326', `${TVDB}fanart/original/289906-7.jpg`], // Owari no Seraph
  ['tt11448214', `${TVDB}series/380654/backgrounds/5f37a95096e26.jpg`], // Kanojo, Okarishimasu
  ['tt1685401', 'https://media.kitsu.app/anime/cover_images/5187/large.jpg'], // Gakuen Mokushiroku: HIGHSCHOOL OF THE DEAD
  ['tt3115338', `${TVDB}fanart/original/275670-3.jpg`], // Nisekoi
  ['tt3874528', `${TVDB}fanart/original/278329-1.jpg`], // Mahouka Koukou no Rettousei
  ['tt30472557', `${TVDB}v4/series/397934/backgrounds/62f7545a78181.jpg`], // Chainsaw Man: Reze-hen
  ['tt2122656', `${TVDB}fanart/original/252471-11.jpg`], // Guilty Crown
  ['tt8086718', `${TVDB}fanart/original/5b02a8de7542e.jpg`], // Grand Blue
  ['tt9817980', `${TVDB}v4/series/354170/backgrounds/68500946411d3.jpg`], // Domestic na Kanojo
  ['tt15529074', `${TVDB}v4/series/402117/backgrounds/623b2ad579135.jpg`], // Kawaii dake ja Nai Shikimori-san
  ['tt8438524', `${TVDB}fanart/original/5b3afb968368e.jpg`], // Isekai Maou to Shoukan Shoujo no Dorei Majutsu
  ['tt10974198', `${TVDB}fanart/original/5d967c88d2557.jpg`], // Shinchou Yuusha: Kono Yuusha ga Ore TUEEE Kuse ni Sh
  ['tt4958580', `${TVDB}fanart/original/295222-2.jpg`], // GATE: Jieitai Kanochi nite, Kaku Tatakaeri
  ['tt3532752', `${TVDB}fanart/original/283935-4.jpg`], // Trinity Seven
  ['tt5556656', `${TVDB}fanart/original/305082-1.jpg`], // Koutetsujou no Kabaneri
  ['tt3257166', `${TVDB}v4/series/276890/backgrounds/659d52e993d9d.jpg`], // Black Bullet
  ['tt1308089', `${TVDB}fanart/original/83322-1.jpg`], // Toaru Majutsu no Index
  ['tt6783056', `${TVDB}fanart/original/319410-1.jpg`], // Eromanga Sensei
  ['tt11428630', `${TVDB}series/373679/backgrounds/5e7ee38887ba0.jpg`], // Itai no wa Iya nano de Bougyoryoku ni Kyokufuri Shit
  ['tt1158671', `${TVDB}fanart/original/81178-3.jpg`], // Ookami to Koushinryou
  ['tt7657580', `${TVDB}fanart/original/332162-2.jpg`], // Blend S
  ['tt7163698', `${TVDB}fanart/original/327007-2.jpg`], // Gamers!
  ['tt2377452', `${TVDB}fanart/original/261249-6.jpg`], // K
  ['tt4831392', `${TVDB}fanart/original/293119-1.jpg`], // Monster Musume no Iru Nichijou
  ['tt2645500', `${TVDB}fanart/original/251908-1.jpg`], // Boku wa Tomodachi ga Sukunai
  ['tt4219258', `${TVDB}fanart/original/284719-1.jpg`], // Shinmai Maou no Testament
  ['tt5095466', `${TVDB}fanart/original/293996-2.jpg`], // Gakusen Toshi Asterisk
  ['tt0978553', 'https://s4.anilist.co/file/anilistcdn/media/anime/banner/1195-IgKkWPVvWHmf.jpg'], // Zero no Tsukaima
  ['tt12598008', `${TVDB}v4/series/377902/backgrounds/60cd3fab021c5.jpg`], // Kumo desu ga, Nani ka?
  ['tt1515996', `${TVDB}fanart/original/114921-3.jpg`], // Toaru Kagaku no Railgun
  ['tt12457334', `${TVDB}series/371436/backgrounds/5f0341e7b771b.jpg`], // Majo no Tabitabi
  ['tt12464182', `${TVDB}series/381406/backgrounds/5ee6d1928a090.jpg`], // Uzaki-chan wa Asobitai!
  ['tt8515062', 'https://media.kitsu.app/anime/cover_images/41149/large.jpg'], // Asobi Asobase
  ['tt1751305', `${TVDB}fanart/original/194961-1.jpg`], // Ore no Imouto ga Konna ni Kawaii Wake ga Nai
  ['tt7521578', `${TVDB}fanart/original/337120-1.jpg`], // citrus
  ['tt13544802', `${TVDB}v4/series/398544/backgrounds/60c3a856a7c22.jpg`], // Seirei Gensouki
  ['tt13399402', `${TVDB}v4/series/389422/backgrounds/6152f655cf11c.jpg`], // Genjitsu Shugi Yuusha no Oukoku Saikenki
  ['tt1216222', `${TVDB}fanart/original/81831-7.jpg`], // To LOVE-Ru
  ['tt10883006', `${TVDB}series/368862/backgrounds/62026402.jpg`], // Ore wo Suki nano wa Omae dake ka yo
  ['tt16255458', `${TVDB}v4/series/412826/backgrounds/61dce5747fc52.jpg`], // Otomege Sekai wa Mob ni Kibishii Sekai desu
  ['tt1899022', `${TVDB}fanart/original/195711-1.jpg`], // Kami nomi zo Shiru Sekai
  ['tt13676344', `${TVDB}v4/series/393810/backgrounds/60b4238478f62.jpg`], // Shuumatsu no Valkyrie
  ['tt13463778', `${TVDB}v4/series/395486/backgrounds/60d925fa2bdde.jpg`], // Kanojo mo Kanojo
  ['tt2339875', `${TVDB}fanart/original/257516-4.jpg`], // Accel World
  ['tt2552240', `${TVDB}fanart/original/264052-1.jpg`], // Ore no Kanojo to Osananajimi ga Shuraba Sugiru
  ['tt13483212', `${TVDB}v4/series/400573/backgrounds/606c338a52e45.jpg`], // Shin no Nakama ja Nai to Yuusha no Party wo Oidasare
  ['tt2789238', 'https://media.kitsu.app/anime/cover_images/7715/large.jpg'], // Strike the Blood
  ['tt13758670', 'https://media.kitsu.app/anime/cover_images/43837/large.jpg'], // Sentouin, Hakenshimasu!
  ['tt5105452', `${TVDB}fanart/original/283946-1.jpg`], // Gakkou Gurashi!
]);

/** أنمي رُوجعت صورته في metahub بالعين وهي سليمة. */
const SEEN = ids(`
11emw 12075 12klr 1317h 144p4 14xc7 14xz4 150ah 15cy3 15pc2 1782m 17yp6 186ti 18yzw 18z2c 19ve3 1a3j3 1an51 1bspv 1c84y 1c89c 1d7vg 1dhva 1dhvk 1dhvs
1dqak 1dx8k 1e67d 1e6mb 1eccj 1ekrc 1ezvw 1fz7u 1ivf0 1ivrw 1j7es 1jjuu 1n68g 1q7na 1r28a 1rip0 1rlkm 1uj8s 1uk6k 1ur2g 1ur2u 1wal 1x4mu 1z1f 1zz2c
20ubw 210h 21jym 21jz 22aj 23h2 24zmo 2505g 25fiq 25g5q 25hcq 25mlg 26g5k 27ogs 2872a 2883q 2a8u6 2bhim 2bsd6 2bsdk 2cnwk 2cte4 2ejj 2fmo 2jppg 2kcy
2lj8 2lvcg 2lyya 2on3a 2pd2g 2q1w0 2qnva 2qy9o 2r35u 2rjpk 2t7v 2tcl4 2teio 2xe16 2ya36 2yh2y 2zpma 2zum 30g7u 31bgu 3406o 34iie 35ue2 361qu 363ri
36hh2 373ly 3a6wm 3ak7o 3au2o 3c6v4 3cl2k 3ctmc 3cy6u 3d1z 3dqi0 3e7eg 3h5y2 3h5ys 3hjug 3iee0 3is1g 3lwu 3m7ca 3n0h8 3n2a 3okza 3rwd2 3rxvu 3s5dg
3s76e 3s9lm 3t7ym 3tp52 3udgy 3uqdi 3w4u2 3yr9u 3yul 40swm 42qae 47pk4 47xe4 48uvc 48yx4 49cvg 4asli 4b3cy 4bof4 4d10y 4dbg2 4fi0q 4g7pa 4k8bg 4km2
4lb5u 4lxuw 4m04s 4mzeg 4ncyg 4nyts 4okqq 4qmsk 4qqga 4r0eu 4walw 4ww38 4wxi8 52i88 55gk2 55uf4 55wlm 569t4 58d7u 59dh 5crcm 5creg 5e2du 5e2e4 5i1a8
5jfa6 5jhuu 5k3be 5m1b6 5o3gc 5o91m 5pfrs 5rgs6 5vuak 5zc5 5zt84 63c6g 663uw 67xr 68gxg 68kja 6f022 6kgmu 6khxu 6kpbk 6m29u 6mxqk 6qtew 6r28 6sgge
6sqfo 6ycpg 6z6z 6zyf0 71dr4 74b48 74yda 75hpy 76fbm 76k7u 7a2qi 7bvzc 7bw0i 7ckby 7ehbc 7fv1 7hupm 7itcq 7ktnc 7n0je 7o1zc 7sud0 7sufy 7tejq 7umsu
7uu5s 7uw4o 7vy9q 7vya4 7wxec 7xb3k 7zes8 83uxq 85rmq 86182 88w8m 89l04 8a60k 8bv9 8ejwo 8ejxe 8eyae 8hw9e 8j5zc 8m9xo 8phrk 8pt56 8pu3q 8w4ns 8wzs4
914d 927aw 929fk 92l28 92yb 959b 97v82 9be1 9bf6 9fb12 9iehe 9malq 9nwjc 9q8yk 9s44g 9z4sa a5un0 a7rs4 abc8 am3w apvg bcmgy btv5g ciqvk cmll8 cmln8
cmlzq cr6p6 cvf92 d1zjc d30cs d8uyg d9x0w dl274 doonq dry72 e5hde efbc8 fd83i fx7m8 g9r9a gbnv0 gdxqs gluh gtqhi guuqz gyhx h2tum h4rum h7uqy hbbs
hbui hhxp hhxz hmjnz hznwb i4kq i92y idht iga2 iga3 ij927 iscz isqp ivoe8 izhzv j9067 jdd2g jdofd jezzd jfkyi jjgrl jnx08 jo998 jstf jsu6v kmx6 l2nh
l6z6 l6zc lb7u lch1 lgcfn lsb3m m0see mcg5g n0bxm na58 najbl najjp nefqq nz9w o53fr q0sl s7uy slvm szj9 t20q u84q vqot wrbq xpkd xy80 y0ua z0yo z4qt
`);

/** أنمي لم تُراجَع صورته في metahub: لا تُعرض، ولو فُتح العمل من السينما. */
const UNSEEN = ids(`
104gl 104gy 104j0 108bh 108bk 10b49 10i2w 110wk 1194a 11f97 122is 125nq 129ma 12jho 1311p 13fd2 14iw5 14l1s 14xcn 14xlw 15hut 15u87 165u8 16prb 16ukf
171ks 175gt 186on 186pb 18ihd 18myo 18per 1a181 1avpz 1ax8g 1b311 1b4al 1bt37 1c854 1c85s 1c86k 1c86s 1c88g 1c894 1cfmh 1civc 1ckys 1cn20 1d3m4 1d61w
1d646 1d64c 1dhy8 1dt30 1e5y7 1e6gj 1e6hv 1e6m7 1e6wt 1edwq 1evwg 1ewur 1f6ak 1f85y 1fjbn 1gpc4 1hb2u 1ipak 1ipba 1ipc6 1iyh6 1j7ey 1j8b8 1jmou 1k7we
1kewc 1kewg 1kide 1lyrq 1noy6 1pa80 1q92i 1q95y 1q96u 1qdaw 1qdbk 1qkb0 1r27u 1r28g 1r28k 1rfgq 1rwqw 1swfm 1sxs2 1uj48 1uk5q 1uk62 1ur1y 1v1fa 1vjs
1vox2 1wiae 1wigc 1wk4q 1wzjs 1ylrs 1ynwy 1zmce 1zmds 20st8 20u4c 215i2 2198k 21kdy 21klw 220ic 227hg 22k9 22m8k 22xjm 23dqq 23dqw 23fgm 23yzw 23zw
24dx6 24wrc 24y8e 25vuw 260jk 274x2 275n 27rd 286x2 28mo4 28r0 295rk 29a0k 29bmk 29v9w 2a8u8 2b3g 2bc0q 2bhc4 2bo0 2cnws 2cnx2 2cpgk 2ctf4 2dcge 2dche
2df0g 2df0s 2epja 2ft3 2fts 2idri 2ifi2 2ifl8 2jkyq 2mz70 2o820 2qzku 2si9o 2u8f4 2vk5e 2vm36 2vpb8 2x64u 2zoaa 31r0 31r6 32m5k 33bwm 348bi 34bdq
34gzc 34jy8 34ziq 3628i 36a0o 36bys 36c0s 36jr2 36k9m 36lqg 36s3g 37606 385ji 38qlu 38uv4 39e1c 3cc24 3dq4w 3dt98 3dw0m 3etg 3hbxa 3hgdi 3hmw6 3hnri
3hrpa 3i0m6 3i88q 3iitc 3ikli 3jmcc 3kp40 3l6yi 3muds 3n2w 3ni2e 3ni3g 3nkl0 3nlbi 3nnok 3nvpe 3p6lu 3pbt2 3reyy 3rsom 3rzko 3rzlk 3t7ck 3to00 3txjq
3ub54 3ubfg 3uh14 3uqss 3usc2 3utw6 3uuxg 3wd7q 3wx1 3x1gc 3x9ym 3xj1g 3yaka 3zgbg 407nq 412oo 41982 42654 430n0 433l 43wf4 43x7y 447t4 4545 47yl2
48frw 48mig 49hjk 49kbm 4auua 4bogk 4dkjw 4ehu 4ftg4 4fy9a 4gfgi 4gvq 4h1f0 4hjyo 4i7u 4icy 4ipue 4kwxw 4lmem 4n63 4nhri 4p9ei 4pceg 4q1nm 4q6wk 4qa54
4qi3e 4r3b 4roz4 4t3qw 4ts5w 4v936 4wdbw 4wszu 4wtxc 4ww6e 4ww9g 4xap0 4y7u0 4zfvu 4zvag 50208 51f3 51un 55a6q 55bh6 56c6y 57hy0 59eac 5ba6 5bsk0
5c45c 5crim 5cruk 5d0v4 5d6n8 5dt60 5dzca 5dze8 5eqkc 5etce 5f2ca 5fe86 5h1u4 5h1yi 5h9ok 5hqaw 5kdim 5line 5lvlo 5m4ru 5mq4k 5nrv0 5o3gs 5o5py 5o6fc
5omtk 5p78e 5qirs 5skju 5um20 5um3m 5um5w 5unrm 5unso 5unvc 5uny8 5v4cw 5vu1e 5vw3a 5wel 5zpu 63rw8 63uae 646w 6579q 65s70 65s9y 65xv 66kte 67a90
67a9e 67i8g 67i8m 67kum 67u4w 67u5e 6815g 68ez8 68f1o 68oxe 68t2 6cq0i 6dl7q 6ergk 6h9dc 6hb8e 6hr1q 6ifj4 6jcxy 6jd5e 6jdqa 6jy8a 6n0xa 6nkjc 6nwhm
6nwkq 6sggw 6sycq 6ta40 6u2a 6zxua 7028 70z8w 71nm 71nn 72rfg 72rh8 75g36 75v7k 78fn8 7bbrm 7br1w 7bw04 7caw8 7d33w 7dbou 7dkhc 7dtva 7e3v4 7epbu
7etau 7f5fw 7f7u 7fxq 7fz7i 7g82 7kco6 7kyne 7lwxw 7mnt2 7o3x0 7ogxa 7rpde 7s0gg 7s2z2 7u7vg 7urge 7v5py 7vht 7wsa6 7yafo 7yef2 7yovu 7zqcm 81ycm
82b64 83cfy 83vtw 83zk6 84lnw 855he 85ap 85z5g 8690 88w8g 89ea 89l2o 8auue 8b4v8 8b7j 8bhe 8bqx 8gdti 8j0du 8jvim 8kk6i 8kns2 8ktdu 8m56g 8m9xw 8oo5e
8p0eg 8p8x8 8qer8 8s2m 8x38c 8y2kw 8ymsi 91mhg 92l2k 95moc 96dvy 96sb2 96x2o 96yes 96yog 973o2 975xm 97ipg 9806u 98xuy 98y2w 991hk 9ahm 9cywi 9d0i2
9dce6 9dxck 9en0e 9fb1q 9h22k 9igv8 9mam8 9mv8o 9qngm 9ym9 9ytra 9zbgw a3pws a7be a7t4 ackfw ackn aeh7 agwt aknq amek b1u32 b23sk bg0vw bjlbg btewg
btj9w cmbrw cmqg8 cn1i8 cn72a cpfms cpimw cpinm cv5fe cww18 d07eu d07fo d20su d20ty d20uo d30dy d3ck6 d3wl2 d5ejm d8vgq d979s d9x16 dd1rs dm5po dmldw
dplyq drt86 f1qsa fasdo fbaku fd6ko fgngu fqx5d fvxta g74pa g7sk3 ga63c gb3cd gbdki gbpem gcmbz gd3g5 geghp genn geydp gktez gnxof gnxry gox1d gpwi3
gqanv gqap8 gqbtz gqyij gtlni gu4vc gupml gv742 gw1rs gxv94 gyfi7 gyhg gzl66 h1qkx h2isq h2tyw h4qpa hcm1t hd1k hd96y hd973 hhxq hjyvx hkik1 hkqoy
hmjny hwx3n hy5d1 hyt39 i02hi i5gzy i5m62 i5m6n i8t1f i8t26 i9s4o i9sat id3np ift0b ig7ss ij92m ijgzj ijkhl ikfoz ilsra irgww it7pk itth1 iyje9 iyvt9
iyy7m j0l2g j18o1 j1c9w j1cn7 j1cq7 j3nh3 j5nox j7w8h j8gje j90a2 j90bm j92wd j99c0 j9ve jact2 javke jbxbo jcmj0 jcrqp jct06 jcv0l jd41g jd485 jd4cy
jdcvc jdhn4 jdpox jeasa jeqmj jhjpk jhrlx jhsa4 jib3l jj9zq jjpo3 jke9o jn4a8 jnrxi jodu0 jojus jol5g jquar jtxt9 jtyq2 ju46g jvji2 jw4d jw4j jxf63
jxkeb k0i4i k8q35 kbb0s km1fo km1yj km28k kmus kp0r kq74x kuh56 kujt kwwi8 kyk3 l19wk l1ao l1lp9 l3ivg l3j0p l3jlz l3jvv l73q l7t17 l7t3q lantl lgtjv
lkjsu lpnw2 lsb44 lsb4w lsb78 lt52r m268 m3gny m6b9u mcgfm mcgmj mgo5j mgoh mn9x6 mscc8 mz0n n0c6d n0dp9 n3kez n5621 n7f56 n7fpw n7hi5 n8za5 najj7
ncts1 nd75g ndna4 ngkaw nhejs njq02 notr nrshr o1ky o492 o9m3 ob00 okqrs om05 ovgs owcl owdd p25l pmuz px62 pxwj q10l q2d8 q2f8 q8k0 qo4b reb2 rm6l
rv80 rwlw shtm spd2 speu ssrh sw3r u78f u9d3 uhq3 v3b0 viwk vlk4 vmbj vr0z vswl vuf7 waar whqx whxr xml5 xy83 y0e6 y0no yiy4 z0xh z0yp z2vq z2y4 zhh6
zyex
`);

/** أفلام ومسلسلات خلفيتها غير لائقة: يُعرض الملصق. */
const CINEMA = ids(`
39i92 6a9bm 6e0ag 6h3r 6n6r h56e k75c st70
`);

/** صورة TVDB لا تصلح بنرًا: غير لائقة، أو شعار وكتابة بلا مشهد. */
const UNFIT = new Set([
  'fanart/original/105131-3.jpg',
  'fanart/original/116001-1.jpg',
  'fanart/original/117081-1.jpg',
  'fanart/original/128171-1.jpg',
  'fanart/original/131471-1.jpg',
  'fanart/original/133341-2.jpg',
  'fanart/original/150461-1.jpg',
  'fanart/original/171591-14.jpg',
  'fanart/original/171741-3.jpg',
  'fanart/original/172781-3.jpg',
  'fanart/original/173301-1.jpg',
  'fanart/original/194541-1.jpg',
  'fanart/original/195721-4.jpg',
  'fanart/original/247934-1.jpg',
  'fanart/original/247997-1.jpg',
  'fanart/original/249866-3.jpg',
  'fanart/original/254654-4.jpg',
  'fanart/original/254667-4.jpg',
  'fanart/original/257571-2.jpg',
  'fanart/original/259641-4.jpg',
  'fanart/original/259645-1.jpg',
  'fanart/original/267705-2.jpg',
  'fanart/original/270058-5.jpg',
  'fanart/original/272072-2.jpg',
  'fanart/original/272129-2.jpg',
  'fanart/original/273002-2.jpg',
  'fanart/original/277464-2.jpg',
  'fanart/original/278371-5.jpg',
  'fanart/original/283937-2.jpg',
  'fanart/original/283963-4.jpg',
  'fanart/original/289744-6.jpg',
  'fanart/original/293774-1.jpg',
  'fanart/original/296072-3.jpg',
  'fanart/original/299326-4.jpg',
  'fanart/original/300816-3.jpg',
  'fanart/original/307112-5.jpg',
  'fanart/original/314286-2.jpg',
  'fanart/original/315164-1.jpg',
  'fanart/original/321209-1.jpg',
  'fanart/original/327014-2.jpg',
  'fanart/original/329313-2.jpg',
  'fanart/original/332771-1.jpg',
  'fanart/original/334706-2.jpg',
  'fanart/original/336480-1.jpg',
  'fanart/original/337939-2.jpg',
  'fanart/original/338455-1.jpg',
  'fanart/original/343384-1.jpg',
  'fanart/original/5bb64ca385dd5.jpg',
  'fanart/original/5c3406b189252.jpg',
  'fanart/original/5ca14707b66a1.jpg',
  'fanart/original/5d892076d0d8e.jpg',
  'fanart/original/70861-1.jpg',
  'fanart/original/78814-2.jpg',
  'fanart/original/78900-2.jpg',
  'fanart/original/79719-6.jpg',
  'fanart/original/80478-2.jpg',
  'fanart/original/81830-2.jpg',
  'fanart/original/82807-7.jpg',
  'fanart/original/84768-1.jpg',
  'fanart/original/87931-7.jpg',
  'series/247949/backgrounds/60224509de7b9.jpg',
  'series/321532/backgrounds/5e8749288f48b.jpg',
  'series/332994/backgrounds/60423449cf507.jpg',
  'series/335088/backgrounds/5f0362cfb8bf8.jpg',
  'series/346948/backgrounds/5ff17e8a997f1.jpg',
  'series/359955/backgrounds/5ede052180fe9.jpg',
  'series/368565/panels/62065686.jpg',
  'series/376751/backgrounds/5e7e1bf3e8fc4.jpg',
  'series/379923/backgrounds/5f0c26df9ec04.jpg',
  'v4/series/272309/backgrounds/6429264cb01e1.jpg',
  'v4/series/385374/backgrounds/60f07466cc8de.jpg',
  'v4/series/388643/backgrounds/60f756f7c0bff.jpg',
  'v4/series/394340/backgrounds/606d8190725ab.jpg',
  'v4/series/401856/backgrounds/616486b990d74.jpg',
  'v4/series/401911/backgrounds/60906b1ccc55f.jpg',
  'v4/series/402374/backgrounds/61cb35348d76d.jpg',
  'v4/series/402831/backgrounds/61ae78146dee7.jpg',
  'v4/series/406592/backgrounds/60f03d9c63fb2.jpg',
  'v4/series/409723/backgrounds/613bc5748782a.jpg',
  'v4/series/412696/backgrounds/619a9d23aad5e.jpg',
  'v4/series/412806/backgrounds/6319598f19aee.jpg',
  'v4/series/413333/backgrounds/61b512fc8b22d.jpg',
  'v4/series/413515/backgrounds/61c0cd45491d5.jpg',
  'v4/series/414096/backgrounds/630b6629003ee.jpg',
  'v4/series/418185/backgrounds/63adb0a5a8578.jpg',
  'v4/series/420550/backgrounds/628f35201f6e9.jpg',
  'v4/series/421069/backgrounds/62a220976c9ca.jpg',
  'v4/series/426703/backgrounds/651ad04005617.jpg',
  'v4/series/427919/backgrounds/64383a980a384.jpg',
  'v4/series/432449/backgrounds/6411e692c764a.jpg',
  'v4/series/432632/backgrounds/6442a37fa0fc7.jpg',
  'v4/series/432845/backgrounds/6568c2160a1de.jpg',
  'v4/series/434704/backgrounds/64591da3359fa.jpg',
  'v4/series/439755/backgrounds/650983047a773.jpg',
  'v4/series/440057/backgrounds/6510cbc7893f2.jpg',
  'v4/series/440450/backgrounds/6525104764c13.jpg',
  'v4/series/441190/backgrounds/6703f4c389807.jpg',
  'v4/series/445009/backgrounds/66891d9fbf2eb.jpg',
  'v4/series/448477/backgrounds/660dde5e37f20.jpg',
  'v4/series/452091/backgrounds/668ec0ebc4394.jpg',
  'v4/series/452826/backgrounds/67b9d8c12e172.jpg',
  'v4/series/453992/backgrounds/66d465ecec39e.jpg',
  'v4/series/457532/backgrounds/675235c86ef23.jpg',
  'v4/series/459942/backgrounds/67a53a2146819.jpg',
  'v4/series/462400/backgrounds/67f6bee46a607.jpg',
  'v4/series/473423/backgrounds/6a3df111cf853.jpg',
  'v4/series/477424/backgrounds/6ac671666eb72.jpg',
]);

/** بنر AniList غير لائق: يُعرض الغلاف. */
const BANNERS = new Set([
  '101289-7QX6ttnb5U9F.jpg',
  '106509-LWc69en5SVn9.jpg',
  '112125-ZnYfoMkGyTDh.jpg',
  '146346-e8EuKgmG7pRa.jpg',
  '18677-9KTep1CUxQy0.jpg',
  '20678-OJNSBFQsH20P.png',
  '20839-wURJUbLirhKT.jpg',
  '21093-C8tuv3TH9I5c.jpg',
  '21660-XD9aRV9m4lMi.jpg',
  '5042-LLZm8WBGkvxe.jpg',
  '99586-2YfhPTvoBlv7.jpg',
  'n20774-jOILjfCebayq.jpg',
  'n21639-4w5iH0RUYIL6.jpg',
  'n7817-ktqkezf9CKH8.jpg',
]);

const imdbOf = (url) => /^https:\/\/images\.metahub\.space\/background\/[a-z]+\/(tt\d+)\//.exec(url)?.[1] ?? null;
const unfit = (url) => (url.startsWith(TVDB) && UNFIT.has(url.slice(TVDB.length)))
  || (/^https:\/\/s4\.anilist\.co\/.*\/banner\//.test(url) && BANNERS.has(url.slice(url.lastIndexOf('/') + 1)));

/** صورة عريضة من أي مصدر: كما هي إن كانت سليمة، أو بديلها الرسمي، أو null فيُعرض ما بعدها ثم الغلاف. */
export function officialArt(url) {
  if (typeof url !== 'string' || !url || unfit(url)) return null;
  const imdb = imdbOf(url);
  if (!imdb) return url;
  if (REPLACED.has(imdb)) return REPLACED.get(imdb);
  const n = numberOf(imdb);
  return UNSEEN.has(n) || CINEMA.has(n) ? null : url;
}

/** خلفية عمل برقم IMDb وحده (السينما، والمشغّل الأصلي). */
export const imdbBackdrop = (imdb, size = 'medium') =>
  (/^tt\d+$/.test(String(imdb ?? '')) ? officialArt(`https://images.metahub.space/background/${size}/${imdb}/img`) : null);

/** صور الأنمي العريضة بترتيبها: الرسمي أولًا، وmetahub لما رُوجع وحده. `sizes` مقاسات metahub المطلوبة. */
export function officialBackdrops(art, sizes = ['large', 'medium']) {
  const imdb = /^tt\d+$/.test(art?.imdb ?? '') ? art.imdb : null;
  const crowd = imdb && (REPLACED.has(imdb) || SEEN.has(numberOf(imdb))) ? sizes.map((size) => imdbBackdrop(imdb, size)) : [];
  return [...new Set([officialArt(art?.fanart), ...crowd].filter(Boolean))];
}
