/* ====================
   GLOBAL AUDIO CONTEXT
==================== */
let audioContext = null;

/* ====================
   DTMF FREQUENCIES
==================== */
const DTMF = {
    "1":[697,1209], "2":[697,1336], "3":[697,1477],
    "4":[770,1209], "5":[770,1336], "6":[770,1477],
    "7":[852,1209], "8":[852,1336], "9":[852,1477],
    "0":[941,1336]
};

const LETTER_MAP = {
    a:["2",1], b:["2",2], c:["2",3],
    d:["3",1], e:["3",2], f:["3",3],
    g:["4",1], h:["4",2], i:["4",3],
    j:["5",1], k:["5",2], l:["5",3],
    m:["6",1], n:["6",2], o:["6",3],
    p:["7",1], q:["7",2], r:["7",3], s:["7",4],
    t:["8",1], u:["8",2], v:["8",3],
    w:["9",1], x:["9",2], y:["9",3], z:["9",4]
};

/* ====================
   TIMING
==================== */
const TONE_TIME = 0.18;
const GAP_TIME = 0.06;
const LETTER_GAP = 0.25;

/* ====================
   RESET BUTTON EVENTS
==================== */
window.onload = () => {

    const textInput  = document.getElementById("textInput");
    const playBtn    = document.getElementById("playBtn");
    const saveBtn    = document.getElementById("saveBtn");
    const audioInput = document.getElementById("audioInput");
    const decodeBtn  = document.getElementById("decodeBtn");
    const statusText = document.getElementById("status");

    /* ---------- AUDIO UNLOCK ---------- */
    async function ensureAudio() {
        if (!audioContext) audioContext = new AudioContext();
        if (audioContext.state === "suspended") await audioContext.resume();
    }

    /* ---------- PLAY BUTTON ---------- */
    playBtn.onclick = async () => {
        await ensureAudio();
        statusText.textContent = "Playing...";
        await playText(textInput.value.toLowerCase());
        statusText.textContent = "Done";
    };

    /* ---------- SAVE WAV BUTTON ---------- */
    saveBtn.onclick = async () => {
        await ensureAudio();
        statusText.textContent = "Generating file...";
        const buffer = await renderText(textInput.value.toLowerCase());
        downloadWav(buffer);
        statusText.textContent = "Saved WAV";
    };

    /* ---------- DECODE BUTTON ---------- */
    decodeBtn.onclick = async () => {
        const file = audioInput.files[0];
        if (!file) {
            statusText.textContent = "No file selected!";
            return;
        }

        statusText.textContent = "Decoding...";
        const arr = await file.arrayBuffer();
        const ctx = new AudioContext({ sampleRate: 44100 });
        const buf = await ctx.decodeAudioData(arr);

        const digits = detectDTMFDigits(buf.getChannelData(0), buf.sampleRate);
        const text = digitsToText(digits);

        statusText.textContent = text || "[empty or not valid DTMF]";
    };

    /* ---------- ENCODER ---------- */
    async function playText(text) {
        for (let ch of text) {
            if (LETTER_MAP[ch]) {
                const [key,count] = LETTER_MAP[ch];
                for (let i=0;i<count;i++) {
                    playDTMF(key);
                    await sleep((TONE_TIME+GAP_TIME)*1000);
                }
                await sleep(LETTER_GAP*1000);
            } else if (DTMF[ch]) {
                playDTMF(ch);
                await sleep((TONE_TIME+LETTER_GAP)*1000);
            } else {
                await sleep(LETTER_GAP*1000);
            }
        }
    }

    function playDTMF(key) {
        const gain = audioContext.createGain();
        gain.gain.value = 0.4;
        gain.connect(audioContext.destination);
        DTMF[key].forEach(freq => {
            const osc = audioContext.createOscillator();
            osc.frequency.value = freq;
            osc.connect(gain);
            osc.start();
            osc.stop(audioContext.currentTime + TONE_TIME);
        });
    }

    /* ---------- SAVE WAV ---------- */
    async function renderText(text) {
        const sr = 44100;
        const estSeconds = text.length * (TONE_TIME + GAP_TIME) * 2;
        const totalSamples = Math.ceil(sr * estSeconds);

        const ctx = new OfflineAudioContext(1, totalSamples, sr);
        let t = 0;

        for (let ch of text) {
            if (LETTER_MAP[ch]) {
                const [key,count] = LETTER_MAP[ch];
                for (let i=0;i<count;i++) {
                    DTMF[key].forEach(f => {
                        const o = ctx.createOscillator();
                        o.frequency.value = f;
                        o.connect(ctx.destination);
                        o.start(t);
                        o.stop(t + TONE_TIME);
                    });
                    t += TONE_TIME + GAP_TIME;
                }
                t += LETTER_GAP;
            } else if (DTMF[ch]) {
                DTMF[ch].forEach(f => {
                    const o = ctx.createOscillator();
                    o.frequency.value = f;
                    o.connect(ctx.destination);
                    o.start(t);
                    o.stop(t + TONE_TIME);
                });
                t += TONE_TIME + LETTER_GAP;
            }
        }
        return await ctx.startRendering();
    }

    function downloadWav(buffer) {
        const wav = audioBufferToWav(buffer);
        const blob = new Blob([wav], {type:"audio/wav"});
        const url = URL.createObjectURL(blob);

        const a = document.createElement("a");
        a.href = url;
        a.download = "dtmf_audio.wav";
        a.click();
        URL.revokeObjectURL(url);
    }

    function audioBufferToWav(buffer) {
        const len = buffer.length * 2 + 44;
        const view = new DataView(new ArrayBuffer(len));
        let offset=0;

        const writeStr = s => [...s].forEach(c => view.setUint8(offset++, c.charCodeAt(0)));

        writeStr("RIFF"); view.setUint32(offset, len-8, true); offset+=4;
        writeStr("WAVEfmt "); view.setUint32(offset,16,true); offset+=4;
        view.setUint16(offset,1,true); offset+=2;
        view.setUint16(offset,1,true); offset+=2;
        view.setUint32(offset,buffer.sampleRate,true); offset+=4;
        view.setUint32(offset,buffer.sampleRate*2,true); offset+=4;
        view.setUint16(offset,2,true); offset+=2;
        view.setUint16(offset,16,true); offset+=2;
        writeStr("data"); view.setUint32(offset,buffer.length*2,true); offset+=4;

        buffer.getChannelData(0).forEach(s => {
            view.setInt16(offset, s * 0x7fff, true);
            offset += 2;
        });

        return view.buffer;
    }

    function sleep(ms) { return new Promise(r=>setTimeout(r,ms)); }

    /* ---------- DECODER (same as before) ---------- */
    const LOW=[697,770,852,941];
    const HIGH=[1209,1336,1477];

    const KEY_MAP = {
        "697,1209":"1","697,1336":"2","697,1477":"3",
        "770,1209":"4","770,1336":"5","770,1477":"6",
        "852,1209":"7","852,1336":"8","852,1477":"9",
        "941,1336":"0"
    };

    function goertzel(samples,f,rate){
        const k=Math.round(0.5+(samples.length*f)/rate);
        const w=2*Math.PI*k/samples.length;
        const c=2*Math.cos(w);
        let s0=0,s1=0,s2=0;
        for(let x of samples){s0=x+c*s1-s2;s2=s1;s1=s0;}
        return s1*s1+s2*s2-c*s1*s2;
    }

    function detectDTMFDigits(data,rate) {
        const frameSize=Math.floor(rate*0.04);
        const minFrames=2;
        const silenceFrames=Math.ceil(LETTER_GAP/0.04);

        let out=[], last=null, tcount=0,sCount=0;

        for(let i=0;i+frameSize<data.length;i+=frameSize){
            const slice=data.slice(i,i+frameSize);
            const low=LOW.map(f=>goertzel(slice,f,rate));
            const high=HIGH.map(f=>goertzel(slice,f,rate));
            const lf=LOW[low.indexOf(Math.max(...low))];
            const hf=HIGH[high.indexOf(Math.max(...high))];
            const key=KEY_MAP[`${lf},${hf}`]||null;

            if(key){
                sCount=0;
                if(key===last) tcount++;
                else{
                    if(last && tcount>=minFrames) out.push(last);
                    last=key; tcount=1;
                }
            }else{
                sCount++;
                if(last && sCount>=silenceFrames){
                    if(tcount>=minFrames) out.push(last);
                    last=null; tcount=0;
                }
            }
        }
        if(last && tcount>=minFrames) out.push(last);
        return out;
    }

    function digitsToText(d){
        const mp={"2":"abc","3":"def","4":"ghi","5":"jkl","6":"mno",
                  "7":"pqrs","8":"tuv","9":"wxyz"};
        let str="",i=0;
        while(i<d.length){
            const key=d[i];
            if(!mp[key]){ str+=key; i++; continue; }
            let c=1;
            while(d[i+c]===key) c++;
            str+=mp[key][(c-1)%mp[key].length];
            i+=c;
        }
        return str;
    }
};
