import { useCameraPermissions } from 'expo-camera';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import { onAuthStateChanged, sendEmailVerification, signOut } from 'firebase/auth';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Dimensions,
    FlatList,
    Image,
    Modal,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { AdminScreen, isAdmin } from './AdminScreen';
import { LoginScreen, RegisterScreen } from './AuthScreens';
import { auth } from './firebaseConfig';

const LOGO_MORPH = require('./assets/images/logomorph.png');

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

// ─── Body Shape Types ────────────────────────────────────────────
const BODY_SHAPES = {
    hourglass: {
        label: 'Hourglass', emoji: '⌛',
        description: 'Balanced shoulders & hips, defined waist',
        tips: ['Wrap styles', 'Fitted tops', 'Belted dresses'],
    },
    rectangle: {
        label: 'Rectangle', emoji: '▭',
        description: 'Balanced proportions, less defined waist',
        tips: ['Peplum tops', 'Ruffled blouses', 'Layered looks'],
    },
    triangle: {
        label: 'Pear / Triangle', emoji: '🔺',
        description: 'Hips wider than shoulders',
        tips: ['Boat necks', 'Statement tops', 'A-line cuts'],
    },
    inverted_triangle: {
        label: 'Inverted Triangle', emoji: '🔻',
        description: 'Shoulders wider than hips',
        tips: ['V-necks', 'Flared bottoms', 'Flowy fabrics'],
    },
    oval: {
        label: 'Apple / Oval', emoji: '🍎',
        description: 'Fuller through the middle',
        tips: ['Empire waists', 'Longline tops', 'Open necklines'],
    },
};

// ─── Style Suggestions ────────────────────────────────────────────
function getSuggestions(prompt, currentStyle) {
    const lower = prompt.toLowerCase();
    const allStyles = [
        { id: 'minimalist', label: 'Minimalist', desc: 'Clean, simple lines with neutral tones', emoji: '⬜' },
        { id: 'vintage',    label: 'Vintage',    desc: 'Retro inspired 60s-90s aesthetic',      emoji: '🕰️' },
        { id: 'streetwear', label: 'Streetwear', desc: 'Urban graphic heavy-weight style',       emoji: '🛹' },
        { id: 'bohemian',   label: 'Bohemian',   desc: 'Free-spirited earthy patterns',          emoji: '🌿' },
        { id: 'athletic',   label: 'Athletic',   desc: 'Performance-driven sporty look',         emoji: '🏃' },
        { id: 'formal',     label: 'Smart Casual',desc: 'Polished yet relaxed appearance',       emoji: '👔' },
        { id: 'abstract',   label: 'Abstract Art',desc: 'Bold artistic patterns',                emoji: '🎨' },
        { id: 'tropical',   label: 'Tropical',   desc: 'Bright floral and nature motifs',        emoji: '🌺' },
    ];
    const scored = allStyles.map(s => {
        let score = Math.random();
        if ((lower.includes('sport') || lower.includes('gym')) && s.id === 'athletic') score += 3;
        if ((lower.includes('flower') || lower.includes('floral')) && (s.id === 'tropical' || s.id === 'bohemian')) score += 3;
        if ((lower.includes('simple') || lower.includes('minimal')) && s.id === 'minimalist') score += 3;
        if ((lower.includes('vintage') || lower.includes('retro')) && s.id === 'vintage') score += 3;
        if ((lower.includes('urban') || lower.includes('street')) && s.id === 'streetwear') score += 3;
        if ((lower.includes('art') || lower.includes('abstract')) && s.id === 'abstract') score += 3;
        return { ...s, score };
    });
    return scored.filter(s => s.id !== currentStyle).sort((a, b) => b.score - a.score).slice(0, 3);
}

// ─── Body Shape Analysis ──────────────────────────────────────────
function analyzeBodyShape(measurements) {
    if (!measurements) return null;
    const { shoulders, hips, torso } = measurements;
    const shoulderWidth = Math.abs(shoulders.right.x - shoulders.left.x);
    const hipWidth = Math.abs(hips.right.x - hips.left.x);
    const torsoHeight = Math.abs(hips.center.y - shoulders.center.y);
    const ratio = shoulderWidth / (hipWidth || 0.001);
    const torsoRatio = torsoHeight / (shoulderWidth || 0.001);
    if (ratio >= 0.9 && ratio <= 1.1 && torsoRatio > 1.2) return 'hourglass';
    if (ratio < 0.85) return 'triangle';
    if (ratio > 1.15) return 'inverted_triangle';
    if (torsoRatio < 1.0) return 'oval';
    return 'rectangle';
}

const getAREngineHTML = (isBackCamera) => `
<!DOCTYPE html>
<html>
<head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
    <script src="https://cdn.jsdelivr.net/npm/@mediapipe/camera_utils/camera_utils.js" crossorigin="anonymous"></script>
    <script src="https://cdn.jsdelivr.net/npm/@mediapipe/pose/pose.js" crossorigin="anonymous"></script>
    <style>
        body, html { margin:0; padding:0; overflow:hidden; background:#000; }
        canvas { width:100vw; height:100vh; object-fit:cover; position:absolute; top:0; left:0; ${!isBackCamera ? 'transform: scaleX(-1);' : ''} }
        #error-log { position:absolute; top:0; left:0; color:red; font-size:10px; z-index:100; pointer-events:none; }
    </style>
</head>
<body>
    <div id="error-log"></div>
    <canvas id="output"></canvas>
    <video id="video" playsinline autoplay style="display:none;"></video>
    
    <script>
        const canvas = document.getElementById('output');
        const ctx = canvas.getContext('2d');
        const video = document.getElementById('video');
        const errLog = document.getElementById('error-log');
        
        let garmentImg = new Image();
        let hasGarment = false;
        let isGarmentLoading = false;

        function log(msg) {
            // errLog.innerText += msg + '\\n';
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'LOG', message: msg }));
        }
        
        window.updateGarment = (uri) => {
            if (!uri) {
                hasGarment = false;
                return;
            }
            log('Updating garment...');
            isGarmentLoading = true;
            garmentImg.onload = () => {
                hasGarment = true;
                isGarmentLoading = false;
                log('Garment loaded successfully');
            };
            garmentImg.onerror = (e) => {
                isGarmentLoading = false;
                log('Garment load failed');
            };
            garmentImg.src = uri;
        };

        // Also keep message listener for backward compatibility or direct events
        window.addEventListener('message', (event) => {
            try {
                const data = JSON.parse(event.data);
                if (data.type === 'GARMENT_UPDATE') {
                    window.updateGarment(data.uri);
                }
            } catch(e) { log('Msg Error: ' + e.message); }
        });

        let croppedImg = null;
        let isCropping = false;

        function autoCropGarment(img) {
            const tempCanvas = document.createElement('canvas');
            const tCtx = tempCanvas.getContext('2d');
            tempCanvas.width = img.width; tempCanvas.height = img.height;
            tCtx.drawImage(img, 0, 0);
            const pixels = tCtx.getImageData(0, 0, img.width, img.height).data;
            let l=img.width, r=0, t=img.height, b=0;
            for (let y=0; y<img.height; y++) {
                for (let x=0; x<img.width; x++) {
                    if (pixels[(y*img.width+x)*4+3] > 20) {
                        l = Math.min(l, x); r = Math.max(r, x);
                        t = Math.min(t, y); b = Math.max(b, y);
                    }
                }
            }
            if (r <= l || b <= t) return img;
            const cropW = r - l, cropH = b - t;
            const finalCanvas = document.createElement('canvas');
            finalCanvas.width = cropW; finalCanvas.height = cropH;
            finalCanvas.getContext('2d').drawImage(img, l, t, cropW, cropH, 0, 0, cropW, cropH);
            return finalCanvas;
        }

        window.updateGarment = (uri) => {
            if (!uri) { hasGarment = false; return; }
            log('Loading garment...');
            const fullImg = new Image();
            fullImg.onload = () => {
                croppedImg = autoCropGarment(fullImg);
                hasGarment = true;
                log('Garment ready & cropped');
            };
            fullImg.src = uri;
        };

        window.addEventListener('message', (event) => {
            try {
                const data = JSON.parse(event.data);
                if (data.type === 'GARMENT_UPDATE') window.updateGarment(data.uri);
            } catch(e) {}
        });

        function drawWarpedGarment(ctx, img, lm) {
            const w = canvas.width, h = canvas.height;
            if (!img.width || !img.height) return;

            // Anatomical Anchors
            const pRS = { x: lm[12].x * w, y: lm[12].y * h }; // Right Shoulder
            const pLS = { x: lm[11].x * w, y: lm[11].y * h }; // Left Shoulder
            const pRE = { x: lm[14].x * w, y: lm[14].y * h }; // Right Elbow
            const pLE = { x: lm[13].x * w, y: lm[13].y * h }; // Left Elbow
            const pRH = { x: lm[24].x * w, y: lm[24].y * h }; // Right Hip
            const pLH = { x: lm[23].x * w, y: lm[23].y * h }; // Left Hip

            // Torso Proportions
            const torsoW = Math.abs(pLS.x - pRS.x);
            const torsoH = Math.abs(((pRH.y + pLH.y)/2) - ((pRS.y + pLS.y)/2));

            // Proportional Fit (16% headroom)
            const headRoom = torsoH * 0.16; 
            const bottomExt = torsoH * 0.25;

            // FACE-CAPPING TECHNOLOGY (Fixes face-covering when arms are raised)
            // Use Mouth/Chin line as a hard vertical limit
            const chinY = ((lm[9].y + lm[10].y) / 2) * h;
            // The top of the shirt MUST stay below the chin area
            const safeTopRY = Math.max(pRS.y - headRoom, chinY + (torsoH * 0.05));
            const safeTopLY = Math.max(pLS.y - headRoom, chinY + (torsoH * 0.05));

            // Perspective Quads (Frontal Bias)
            const fTL = { x: Math.min(pRS.x, pRE.x) - torsoW * 0.18, y: safeTopRY };
            const fTR = { x: Math.max(pLS.x, pLE.x) + torsoW * 0.18, y: safeTopLY };
            const fBL = { x: fTL.x, y: pRH.y + bottomExt };
            const fBR = { x: fTR.x, y: pLH.y + bottomExt };

            // Render Core
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            
            const u0=0, v0=0, u1=img.width, v1=0, u2=img.width, v2=img.height, u3=0, v3=img.height;
            function drawTriangle(x0,y0,x1,y1,x2,y2, u0,v0, u1,v1, u2,v2) {
                ctx.save();
                ctx.beginPath(); ctx.moveTo(x0,y0); ctx.lineTo(x1,y1); ctx.lineTo(x2,y2); ctx.closePath(); ctx.clip();
                const delta = (u0*v1)+(v0*u2)+(u1*v2)-(v1*u2)-(v0*u1)-(u0*v2);
                if (delta) {
                    const a = (x0*(v1-v2)+x1*(v2-v0)+x2*(v0-v1))/delta;
                    const b = (y0*(v1-v2)+y1*(v2-v0)+y2*(v0-v1))/delta;
                    const c = (x0*(u2-u1)+x1*(u0-u2)+x2*(u1-u0))/delta;
                    const d = (y0*(u2-u1)+y1*(u0-u2)+y2*(u1-u0))/delta;
                    const e = (x0*(u1*v2-u2*v1)+x1*(u2*v0-u0*v2)+x2*(u0*v1-u1*v0))/delta;
                    const f = (y0*(u1*v2-u2*v1)+y1*(u2*v0-u0*v2)+y2*(u0*v1-u1*v0))/delta;
                    ctx.transform(a,b,c,d,e,f);
                    ctx.drawImage(img, 0, 0);
                }
                ctx.restore();
            }
            drawTriangle(fTL.x,fTL.y, fTR.x,fTR.y, fBL.x,fBL.y, u0,v0, u1,v1, u3,v3);
            drawTriangle(fTR.x,fTR.y, fBR.x,fBR.y, fBL.x,fBL.y, u1,v1, u2,v2, u3,v3);

            // REAL-SUIT VOLUME ENGINE
            const midX = (fTL.x + fTR.x) / 2;
            const midY = (fTL.y + fBL.y) / 2;

            // 1. Torso Silhouette Wrap (Side Shadows)
            ctx.save();
            const edgeGrad = ctx.createLinearGradient(fTL.x, midY, fTR.x, midY);
            edgeGrad.addColorStop(0, 'rgba(0,0,0,0.18)');
            edgeGrad.addColorStop(0.15, 'rgba(0,0,0,0)');
            edgeGrad.addColorStop(0.85, 'rgba(0,0,0,0)');
            edgeGrad.addColorStop(1, 'rgba(0,0,0,0.18)');
            ctx.fillStyle = edgeGrad;
            ctx.globalCompositeOperation = 'multiply';
            ctx.fillRect(fTL.x, fTL.y, fTR.x - fTL.x, fBL.y - fTL.y);
            ctx.restore();

            // 2. 3D Volumetric Chest Highlight
            ctx.save();
            const chestGrad = ctx.createRadialGradient(midX, midY - torsoH * 0.1, 10, midX, midY - torsoH * 0.1, torsoW * 0.7);
            chestGrad.addColorStop(0, 'rgba(255,255,255,0.14)');
            chestGrad.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = chestGrad;
            ctx.globalCompositeOperation = 'screen';
            ctx.fillRect(fTL.x, fTL.y, fTR.x - fTL.x, fBL.y - fTL.y);
            ctx.restore();

            // 3. Ambient Occlusion (Bottom Hem Shadow)
            ctx.save();
            const aoGrad = ctx.createLinearGradient(midX, fTL.y, midX, fBL.y);
            aoGrad.addColorStop(0.7, 'rgba(0,0,0,0)');
            aoGrad.addColorStop(1, 'rgba(0,0,0,0.22)');
            ctx.fillStyle = aoGrad;
            ctx.globalCompositeOperation = 'multiply';
            ctx.fillRect(fTL.x, fTL.y, fTR.x - fTL.x, fBL.y - fTL.y);
            ctx.restore();
        }

        const pose = new Pose({ locateFile: (file) => 'https://cdn.jsdelivr.net/npm/@mediapipe/pose/' + file });
        pose.setOptions({
            modelComplexity: 1,
            smoothLandmarks: true,
            enableSegmentation: true,
            smoothSegmentation: true,
            minDetectionConfidence: 0.6,
            minTrackingConfidence: 0.6
        });

        const maskCanvas = document.createElement('canvas');
        const maskCtx = maskCanvas.getContext('2d');
        const garmentCanvas = document.createElement('canvas');
        const garmentCtx = garmentCanvas.getContext('2d');

        pose.onResults((results) => {
            if (video.videoWidth > 0 && (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight)) {
               canvas.width = video.videoWidth; 
               canvas.height = video.videoHeight;
            }
            if (!canvas.width) return;
            
            ctx.save();
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            
            if (results.poseLandmarks) {
                const lm = results.poseLandmarks;
                const conf = (lm[11].visibility + lm[12].visibility) / 2;
                
                window.ReactNativeWebView.postMessage(JSON.stringify({
                    type: 'POSE',
                    shoulders: { left: lm[11], right: lm[12], center: {x:(lm[11].x+lm[12].x)/2, y:(lm[11].y+lm[12].y)/2} },
                    hips: { left: lm[23], right: lm[24], center: {x:(lm[23].x+lm[24].x)/2, y:(lm[23].y+lm[24].y)/2} },
                    neck: { center: lm[0] }, 
                    torso: { width: Math.abs(lm[11].x-lm[12].x), height: Math.abs(lm[24].y-lm[12].y) },
                    confidence: conf
                }));

                if (hasGarment && results.segmentationMask && conf > 0.4) {
                    maskCanvas.width = canvas.width; maskCanvas.height = canvas.height;
                    garmentCanvas.width = canvas.width; garmentCanvas.height = canvas.height;
                    
                    // 1. Draw Garment with HQ Interpolation
                    garmentCtx.save();
                    garmentCtx.clearRect(0,0, garmentCanvas.width, garmentCanvas.height);
                    drawWarpedGarment(garmentCtx, croppedImg || garmentImg, lm);
                    garmentCtx.restore();

                    // 2. High-Contrast Masking (Sharp Edges like reference)
                    maskCtx.save();
                    maskCtx.clearRect(0,0, maskCanvas.width, maskCanvas.height);
                    maskCtx.imageSmoothingEnabled = false; 
                    maskCtx.drawImage(results.segmentationMask, 0, 0, maskCanvas.width, maskCanvas.height);
                    maskCtx.restore();
                    
                    // 3. Precision Skinning
                    garmentCtx.save();
                    garmentCtx.globalCompositeOperation = 'destination-in';
                    garmentCtx.drawImage(maskCanvas, 0, 0, maskCanvas.width, maskCanvas.height);
                    garmentCtx.restore();
                    
                    // 4. Final Composite
                    ctx.drawImage(garmentCanvas, 0, 0, canvas.width, canvas.height);
                }
            } else {
                window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'POSE', confidence: 0 }));
            }
            ctx.restore();
        });

        let lastVideoTime = -1;
        async function processVideo() {
            if (video.currentTime !== lastVideoTime) {
                lastVideoTime = video.currentTime;
                try {
                    await pose.send({ image: video });
                } catch(e) { log('Pose Error: ' + e.message); }
            }
            requestAnimationFrame(processVideo);
        }

        const scrRatioW = Math.max(window.innerWidth, window.innerHeight);
        const scrRatioH = Math.min(window.innerWidth, window.innerHeight);

        navigator.mediaDevices.getUserMedia({ 
            video: { 
                facingMode: ${isBackCamera ? "'environment'" : "'user'"}, 
                width: { ideal: scrRatioW * 2 }, 
                height: { ideal: scrRatioH * 2 } 
            } 
        })
            .then((stream) => {
                video.srcObject = stream;
                video.onloadedmetadata = () => { 
                    video.play(); 
                    requestAnimationFrame(processVideo); 
                    log('Camera started');
                    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'READY' }));
                };
            }).catch(e => {
                log('Camera error: ' + e.message);
                setTimeout(() => window.ReactNativeWebView.postMessage(JSON.stringify({ error: 'Camera error: ' + e.message })), 1000);
            });
    </script>
</body>
</html>
`;

// ─── Body Pose Detector ───────────────────────────────────────────
const BodyPoseDetector = ({ width = SCREEN_WIDTH, height = SCREEN_HEIGHT, isBackCamera = false, onPoseDetected, garmentUri }) => {
    const webviewRef = useRef(null);
    const [isReady, setIsReady] = useState(false);

    const updateGarment = useCallback(async (uri) => {
        if (!webviewRef.current || !isReady) return;
        try {
            let b64str = null;
            if (!uri) b64str = null;
            else if (uri.startsWith('data:image')) b64str = uri;
            else {
                const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
                const ext = uri.split('.').pop().toLowerCase();
                const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
                b64str = `data:${mime};base64,${b64}`;
            }
            const js = `
                if (window.updateGarment) {
                    window.updateGarment(${b64str ? "'" + b64str + "'" : "null"});
                } else {
                    window.dispatchEvent(new MessageEvent('message', { 
                        data: JSON.stringify({ type: 'GARMENT_UPDATE', uri: ${b64str ? "'" + b64str + "'" : "null"} }) 
                    }));
                }
                true;
            `;
            webviewRef.current.injectJavaScript(js);
        } catch(e) {
            console.error('[AR] Update Error:', e);
        }
    }, [isReady]);

    useEffect(() => {
        if (isReady) {
            updateGarment(garmentUri);
        }
    }, [garmentUri, isReady, updateGarment]);

    return (
        <WebView 
            ref={webviewRef}
            source={{ html: getAREngineHTML(isBackCamera), baseUrl: 'https://dashing-sable-9fa047.netlify.app' }} 
            style={{ width, height, position: 'absolute', top: 0, left: 0, backgroundColor: 'black' }}
            javaScriptEnabled domStorageEnabled allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false}
            originWhitelist={['*']}
            onMessage={(event) => { 
                try { 
                    const d = JSON.parse(event.nativeEvent.data); 
                    if (d.type === 'READY') {
                        setIsReady(true);
                    } else if (d.type === 'POSE') {
                        if (onPoseDetected) onPoseDetected(d);
                    } else if (d.type === 'LOG') {
                        console.log('[AR WebView]', d.message);
                    } else if (d.error) {
                        console.warn('[AR WebView Error]', d.error);
                        if (onPoseDetected) onPoseDetected({ error: d.error });
                    } else if (!d.type && onPoseDetected) {
                        // Handle legacy style pose messages (if any)
                        onPoseDetected(d);
                    }
                } catch (e) {} 
            }}
        />
    );
};

// ─── Smoothing ──────────────────────────────────────────────
function smoothKP(prev, next, a = 0.4) { return prev == null ? next : prev * (1 - a) + next * a; }

// ─── Body Tracker Hook ────────────────────────────────────────────
const useRealTimeBodyTracker = (isARActive) => {
    const [bodyMeasurements, setBodyMeasurements] = useState(null);
    const [isTracking, setIsTracking] = useState(false);
    const ref = useRef(null);
    const handlePoseDetected = useCallback((poseData) => {
        if (!isARActive || !poseData) return;
        const p = ref.current;
        const s = {
            shoulders: {
                left:   { x: smoothKP(p?.shoulders?.left?.x,   poseData.shoulders.left.x),   y: smoothKP(p?.shoulders?.left?.y,   poseData.shoulders.left.y) },
                right:  { x: smoothKP(p?.shoulders?.right?.x,  poseData.shoulders.right.x),  y: smoothKP(p?.shoulders?.right?.y,  poseData.shoulders.right.y) },
                center: { x: smoothKP(p?.shoulders?.center?.x, poseData.shoulders.center.x), y: smoothKP(p?.shoulders?.center?.y, poseData.shoulders.center.y) },
            },
            hips: {
                left:   { x: smoothKP(p?.hips?.left?.x,   poseData.hips.left.x),   y: smoothKP(p?.hips?.left?.y,   poseData.hips.left.y) },
                right:  { x: smoothKP(p?.hips?.right?.x,  poseData.hips.right.x),  y: smoothKP(p?.hips?.right?.y,  poseData.hips.right.y) },
                center: { x: smoothKP(p?.hips?.center?.x, poseData.hips.center.x), y: smoothKP(p?.hips?.center?.y, poseData.hips.center.y) },
            },
            neck: { center: { x: smoothKP(p?.neck?.center?.x, poseData.neck.center.x), y: smoothKP(p?.neck?.center?.y, poseData.neck.center.y) } },
            torso: poseData.torso,
            confidence: poseData.confidence,
        };
        ref.current = s;
        setBodyMeasurements(s);
        setIsTracking(poseData.confidence > 0.5);
    }, [isARActive]);
    useEffect(() => { if (!isARActive) { setBodyMeasurements(null); setIsTracking(false); ref.current = null; } }, [isARActive]);
    return { bodyMeasurements, isTracking, handlePoseDetected };
};

// ─── Image Generation Helpers ─────────────────────────────────────
const saveArrayBuffer = async (arrayBuffer) => {
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i += 8192) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    const uri = FileSystem.cacheDirectory + `design-${Date.now()}.jpg`;
    await FileSystem.writeAsStringAsync(uri, btoa(binary), { encoding: FileSystem.EncodingType.Base64 });
    return uri;
};

// ─── Build a prompt that forces garment-only output ─────────────
// KEY INSIGHT: Don't say "no human" — instead describe the OBJECT itself
// (e.g. "a black hoodie garment laying flat") so the AI has no reason to add a person.
const buildCleanPrompt = (userPrompt, styleKeyword) => {
    const item = userPrompt.trim();
    // Frame it as describing the clothing ITEM as an object, not someone wearing it
    return `a ${item} garment, ${styleKeyword} design on the fabric, ` +
        `photographed flat lay from directly above, ` +
        `clothing item resting on pure white surface, ` +
        `no person, no body parts, only the garment visible, ` +
        `professional e-commerce product photo, crisp edges, ` +
        `studio white background, high resolution`;
};

// Strategy A: Pollinations.ai
const genPollinations = async (prompt, style, useModel) => {
    const shortStyle = style.split(',')[0].trim();
    const corePrompt = buildCleanPrompt(prompt, shortStyle);
    const seed = Math.floor(Math.random() * 999999);
    const modelParam = useModel ? '&model=turbo' : '';
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(corePrompt)}?width=512&height=512&nologo=true&seed=${seed}${modelParam}`;
    console.log(`[Gen] Pollinations${useModel ? ' turbo' : ''} → seed=${seed}`);
    console.log(`[Gen] Prompt: ${corePrompt.substring(0, 80)}...`);
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 90000);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(tid);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ab = await res.arrayBuffer();
    if (ab.byteLength < 5000) throw new Error('too small');
    return await saveArrayBuffer(ab);
};

// Strategy B: Stable Horde (community GPUs, completely free, no key)
const genStableHorde = async (prompt, style) => {
    const shortStyle = style.split(',')[0].trim();
    const positivePrompt = buildCleanPrompt(prompt, shortStyle);
    const negativePrompt = '(person:2), (human:2), (model:2), (body:2), (face:2), legs, pants, mannequin, wearing, people, skin, nsfw, realistic portrait';
    const fullPrompt = `${positivePrompt} ### ${negativePrompt}`;
    console.log('[Gen] Trying Stable Horde...');
    const submitRes = await fetch('https://stablehorde.net/api/v2/generate/async', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': '0000000000' },
        body: JSON.stringify({
            prompt: `${fullPrompt} ### ${negativePrompt}`,
            params: { width: 512, height: 512, steps: 25, n: 1, negative_prompt: negativePrompt },
            models: ['stable_diffusion'],
        }),
    });
    if (!submitRes.ok) throw new Error(`Horde submit ${submitRes.status}`);
    const { id } = await submitRes.json();
    if (!id) throw new Error('No job ID');
    for (let i = 0; i < 18; i++) {
        await new Promise(r => setTimeout(r, 5000));
        const chk = await (await fetch(`https://stablehorde.net/api/v2/generate/check/${id}`)).json();
        console.log(`[Gen] Horde poll ${i + 1}: done=${chk.done}`);
        if (chk.done) {
            const status = await (await fetch(`https://stablehorde.net/api/v2/generate/status/${id}`)).json();
            const imgUrl = status?.generations?.[0]?.img;
            if (!imgUrl) throw new Error('No img URL');
            const imgRes = await fetch(imgUrl);
            return await saveArrayBuffer(await imgRes.arrayBuffer());
        }
    }
    throw new Error('Horde timeout');
};

// ─── Main App ─────────────────────────────────────────────────────
export default function App() {
    const [user, setUser] = useState(null);
    const [authLoading, setAuthLoading] = useState(true);
    const [authScreen, setAuthScreen] = useState('login');
    const [showVerificationPrompt, setShowVerificationPrompt] = useState(false);

    const [showAR, setShowAR] = useState(false);
    const [showAdmin, setShowAdmin] = useState(false);
    const [showBodyAnalysis, setShowBodyAnalysis] = useState(false);

    const [prompt, setPrompt] = useState('');
    const [generatedImage, setGeneratedImage] = useState(null);
    const [removedBgImage, setRemovedBgImage] = useState(null);
    const [isGenerating, setIsGenerating] = useState(false);
    const [isRemovingBg, setIsRemovingBg] = useState(false);
    const [selectedStyle, setSelectedStyle] = useState('graphic');
    const [styleSuggestions, setStyleSuggestions] = useState([]);
    const [uploadedDesign, setUploadedDesign] = useState(null);
    const [showPhotoPicker, setShowPhotoPicker] = useState(false);
    const [galleryPhotos, setGalleryPhotos] = useState([]);
    const [galleryLoading, setGalleryLoading] = useState(false);
    const [galleryEndCursor, setGalleryEndCursor] = useState(null);
    const [galleryHasMore, setGalleryHasMore] = useState(true);

    const [cameraFacing, setCameraFacing] = useState('front');
    const [showMeasurements, setShowMeasurements] = useState(true);
    const [showAlignmentGuide, setShowAlignmentGuide] = useState(true);
    const [bodyShape, setBodyShape] = useState(null);
    const [showUserMenu, setShowUserMenu] = useState(false);
    const [permission, requestPermission] = useCameraPermissions();

    const { bodyMeasurements, isTracking, handlePoseDetected } = useRealTimeBodyTracker(showAR);

    useEffect(() => {
        const unsub = onAuthStateChanged(auth, (u) => { if (u) setShowVerificationPrompt(!u.emailVerified); setUser(u); setAuthLoading(false); });
        return () => unsub();
    }, []);

    useEffect(() => { if (bodyMeasurements && isTracking) { const s = analyzeBodyShape(bodyMeasurements); if (s) setBodyShape(s); } }, [bodyMeasurements, isTracking]);

    const handleLogout = async () => Alert.alert('Logout', 'Are you sure?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Logout', style: 'destructive', onPress: async () => { try { await signOut(auth); setGeneratedImage(null); setRemovedBgImage(null); setUploadedDesign(null); setPrompt(''); setShowUserMenu(false); } catch (e) { Alert.alert('Error', e.message); } } }]);
    const handleResendVerification = async () => { if (!user) return; try { await sendEmailVerification(user); Alert.alert('Email Sent', 'Check your inbox.'); } catch (e) { Alert.alert('Error', e.message); } };
    const handleCheckVerification = async () => { if (!user) return; try { await user.reload(); if (user.emailVerified) { Alert.alert('Success', 'Email verified!'); setShowVerificationPrompt(false); } else Alert.alert('Not Verified', 'Check your email.', [{ text: 'OK' }, { text: 'Resend', onPress: handleResendVerification }]); } catch (e) { Alert.alert('Error', e.message); } };

    // Open gallery photo grid picker
    const handleUploadDesign = async () => {
        const { status } = await MediaLibrary.requestPermissionsAsync();
        if (status !== 'granted') {
            Alert.alert('Permission Required', 'Please allow access to your photo library.');
            return;
        }
        // Load first page of photos then open modal
        setGalleryLoading(true);
        setGalleryPhotos([]);
        setGalleryEndCursor(null);
        setGalleryHasMore(true);
        try {
            const page = await MediaLibrary.getAssetsAsync({
                mediaType: MediaLibrary.MediaType.photo,
                first: 30,
                sortBy: MediaLibrary.SortBy.creationTime,
            });
            setGalleryPhotos(page.assets);
            setGalleryEndCursor(page.endCursor);
            setGalleryHasMore(page.hasNextPage);
        } catch (e) {
            Alert.alert('Error', 'Could not load photos: ' + e.message);
        } finally {
            setGalleryLoading(false);
        }
        setShowPhotoPicker(true);
    };

    // Load more photos when scrolling
    const loadMorePhotos = async () => {
        if (!galleryHasMore || galleryLoading) return;
        setGalleryLoading(true);
        try {
            const page = await MediaLibrary.getAssetsAsync({
                mediaType: MediaLibrary.MediaType.photo,
                first: 30,
                after: galleryEndCursor,
                sortBy: MediaLibrary.SortBy.creationTime,
            });
            setGalleryPhotos(prev => [...prev, ...page.assets]);
            setGalleryEndCursor(page.endCursor);
            setGalleryHasMore(page.hasNextPage);
        } catch (e) { console.warn('Load more error', e); }
        finally { setGalleryLoading(false); }
    };

    // When user taps a photo in the picker grid
    const handleSelectPhoto = async (asset) => {
        setShowPhotoPicker(false);
        try {
            // Use asset.uri directly - avoiding getAssetInfoAsync prevents the 
            // ACCESS_MEDIA_LOCATION permission crash on Android.
            const uri = asset.uri;
            if (!uri) { Alert.alert('Error', 'Could not load this photo.'); return; }
            setGeneratedImage(uri);
            setUploadedDesign(uri);
            const noBg = await removeBackground(uri);
            setRemovedBgImage(noBg);
        } catch (e) {
            Alert.alert('Error', 'Failed to load photo: ' + e.message);
        }
    };

    // Background removal
    const removeBackground = async (imageUri) => {
        try {
            setIsRemovingBg(true);
            const base64 = await FileSystem.readAsStringAsync(imageUri, { encoding: FileSystem.EncodingType.Base64 });
            const formData = new FormData();
            formData.append('image_file_b64', base64);
            formData.append('size', 'auto');
            formData.append('type', 'product');
            formData.append('crop', 'false');
            formData.append('scale', 'original');
            formData.append('channels', 'rgba');
            formData.append('semitransparency', 'true');
            const response = await fetch('https://api.remove.bg/v1.0/removebg', { method: 'POST', headers: { 'X-Api-Key': 'fqjsmXk6fqv62jUAGt5hqEWb' }, body: formData });
            if (!response.ok) return imageUri;
            const ab = await response.arrayBuffer();
            if (ab.byteLength < 1000) return imageUri;
            return await saveArrayBuffer(ab).catch(() => imageUri);
        } catch { return imageUri; } finally { setIsRemovingBg(false); }
    };

    // Prompt validation
    const validateUpperGarmentPrompt = (text) => {
        const lower = text.toLowerCase();
        const restricted = ['pants', 'jeans', 'shorts', 'skirt', 'trousers', 'leggings', 'joggers', 'slacks', 'capri', 'bottoms', 'shoes', 'sneakers', 'boots', 'sandals', 'heels', 'footwear', 'hat', 'cap', 'beanie', 'headwear', 'scarf', 'gloves', 'socks', 'underwear', 'bra', 'panties', 'boxers'];
        for (const kw of restricted) if (lower.includes(kw)) return false;
        return true;
    };

    // Generate design — 3 strategies with fallback
    const generateDesign = async () => {
        if (!prompt.trim()) { Alert.alert('Error', 'Please enter a design description'); return; }
        if (!validateUpperGarmentPrompt(prompt)) { Alert.alert('⚠️ Upper Garments & Dresses Only', 'This feature supports upper body garments and dresses only.', [{ text: 'OK' }]); return; }

        setIsGenerating(true);
        setStyleSuggestions(getSuggestions(prompt, selectedStyle));

        const styleModifier = stylesList.find(s => s.id === selectedStyle)?.prompt || '';
        let fileUri = null;

        try {
            // Strategy 1: Pollinations default model
            try {
                console.log('[Gen] Strategy 1: Pollinations default');
                fileUri = await genPollinations(prompt.trim(), styleModifier, false);
            } catch (e1) {
                console.warn('[Gen] S1 failed:', e1.message);
                await new Promise(r => setTimeout(r, 4000));
                // Strategy 2: Pollinations turbo
                try {
                    console.log('[Gen] Strategy 2: Pollinations turbo');
                    fileUri = await genPollinations(prompt.trim(), styleModifier, true);
                } catch (e2) {
                    console.warn('[Gen] S2 failed:', e2.message);
                    await new Promise(r => setTimeout(r, 3000));
                    // Strategy 3: Stable Horde
                    console.log('[Gen] Strategy 3: Stable Horde');
                    fileUri = await genStableHorde(prompt.trim(), styleModifier);
                }
            }

            setGeneratedImage(fileUri);
            setUploadedDesign(null);
            const noBgUri = await removeBackground(fileUri);
            setRemovedBgImage(noBgUri);
        } catch (error) {
            Alert.alert('Generation Failed', 'All image services are currently unavailable. Please check your internet connection and try again.');
            console.error('[Gen] All strategies failed:', error);
        } finally {
            setIsGenerating(false);
        }
    };

    const handleTryAR = async () => {
        if (!permission?.granted) { const { granted } = await requestPermission(); if (!granted) { Alert.alert('Permission Required', 'Camera permission needed for AR'); return; } }
        setShowAR(true);
    };
    const toggleCamera = () => setCameraFacing(p => p === 'front' ? 'back' : 'front');

    const stylesList = [
        { id: 'graphic',   label: 'Graphic',   prompt: 'bold graphic design' },
        { id: 'minimal',   label: 'Minimal',   prompt: 'minimalist clean design' },
        { id: 'vintage',   label: 'Vintage',   prompt: 'vintage retro style' },
        { id: 'abstract',  label: 'Abstract',  prompt: 'abstract artistic pattern' },
        { id: 'nature',    label: 'Nature',    prompt: 'nature inspired design' },
        { id: 'geometric', label: 'Geometric', prompt: 'geometric pattern' },
    ];
    const quickPrompts = ['Green T-shirt', 'White Sleeves', 'Blue Tank top', 'Floral Dress', 'Black Hoodie', 'Red Polo Shirt'];

    // AR Overlay
    const renderOutfitOverlay = () => {
        if (!bodyMeasurements || !isTracking) return null;
        const px = (pt) => ({ x: pt.x * SCREEN_WIDTH, y: pt.y * SCREEN_HEIGHT });
        const ls = px(bodyMeasurements.shoulders.left), rs = px(bodyMeasurements.shoulders.right);
        const lh = px(bodyMeasurements.hips.left), rh = px(bodyMeasurements.hips.right);
        const sw = Math.abs(rs.x - ls.x), th = Math.abs(lh.y - ls.y);
        const cx = (ls.x + rs.x) / 2, cy = (ls.y + lh.y) / 2;
        const nw = sw / SCREEN_WIDTH;
        const wm = Math.max(1.8, Math.min(3.5, nw * 6));
        const hm = Math.max(1.8, Math.min(3.5, (th / SCREEN_HEIGHT) * 5));
        const conf = Math.round(bodyMeasurements.confidence * 100);
        const centered = Math.abs(cx - SCREEN_WIDTH / 2) / (SCREEN_WIDTH / 2) < 0.15 && conf >= 70;
        const sw_norm = Math.abs(bodyMeasurements.shoulders.right.x - bodyMeasurements.shoulders.left.x);
        const th_norm = Math.abs(bodyMeasurements.hips.center.y - bodyMeasurements.shoulders.center.y);
        const hw_norm = Math.abs(bodyMeasurements.hips.right.x - bodyMeasurements.hips.left.x);
        
        const shoulderCm = (sw_norm * 45).toFixed(1), torsoCm = (th_norm * 75).toFixed(1), hipCm = (hw_norm * 45).toFixed(1);
        
        return (
            <>
                {showAlignmentGuide && (
                    <View style={styles.alignmentGuide}>
                        <View style={[styles.aC, styles.aTL]} /><View style={[styles.aC, styles.aTR]} />
                        <View style={[styles.aC, styles.aBL]} /><View style={[styles.aC, styles.aBR]} />
                        <View style={[styles.alignBadge, { backgroundColor: centered ? '#00C9A7CC' : '#FF6B6BCC', flexDirection: 'row', alignItems: 'center' }]}>
                            <MaterialCommunityIcons name={centered ? "check-circle" : "alert-circle"} size={16} color="white" style={{ marginRight: 6 }} />
                            <Text style={styles.alignBadgeText}>{centered ? 'Good Alignment' : 'Centre yourself'}</Text>
                        </View>
                    </View>
                )}
                <View style={styles.trackingIndicator}>
                    <View style={[styles.trackingDot, isTracking && styles.trackingActive]} />
                    <Text style={styles.trackingText}>{isTracking ? `Tracking ${conf}%` : 'Searching...'}</Text>
                </View>
                {showMeasurements && isTracking && (
                    <View style={styles.measurementsPanel}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
                            <MaterialCommunityIcons name="tape-measure" size={18} color="#6C63FF" style={{ marginRight: 8 }} />
                            <Text style={styles.measurementsPanelTitle}>Live Measurements</Text>
                        </View>
                        {[['Shoulder Width', `~${shoulderCm} cm`], ['Torso Length', `~${torsoCm} cm`], ['Hip Width', `~${hipCm} cm`]].map(([l, v]) => (
                            <View key={l} style={styles.measurementRow}><Text style={styles.measurementLabel}>{l}</Text><Text style={styles.measurementValue}>{v}</Text></View>
                        ))}
                        {bodyShape && <View style={styles.measurementRow}><Text style={styles.measurementLabel}>Body Shape</Text><Text style={[styles.measurementValue, { color: '#A78BFA' }]}>{BODY_SHAPES[bodyShape]?.emoji} {BODY_SHAPES[bodyShape]?.label}</Text></View>}
                        <View style={styles.measurementRow}>
                            <Text style={styles.measurementLabel}>Confidence</Text>
                            <View style={styles.confidenceBar}><View style={[styles.confidenceFill, { width: `${conf}%`, backgroundColor: conf > 70 ? '#00C9A7' : conf > 40 ? '#FFD93D' : '#FF6B6B' }]} /></View>
                        </View>
                    </View>
                )}
            </>
        );
    };

    // Loading
    if (authLoading) return <View style={[styles.safeArea, { justifyContent: 'center', alignItems: 'center' }]}><ActivityIndicator size="large" color="#6C63FF" /><Text style={{ color: 'white', marginTop: 16 }}>Loading...</Text></View>;
    if (!user) return authScreen === 'login' ? <LoginScreen onNavigateToRegister={() => setAuthScreen('register')} /> : <RegisterScreen onNavigateToLogin={() => setAuthScreen('login')} />;
    if (showVerificationPrompt && !user.emailVerified) return (
        <SafeAreaView style={styles.safeArea}>
            <View style={styles.verificationContainer}>
                <Text style={styles.verificationEmoji}>📧</Text>
                <Text style={styles.verificationTitle}>Verify Your Email</Text>
                <Text style={styles.verificationText}>We've sent a link to:</Text>
                <Text style={styles.verificationEmail}>{user.email}</Text>
                <Text style={styles.verificationInstructions}>Check your inbox and spam folder, then click the verification link.</Text>
                <TouchableOpacity onPress={handleCheckVerification} style={styles.verificationButton}><Text style={styles.buttonText}>✓ I've Verified My Email</Text></TouchableOpacity>
                <TouchableOpacity onPress={handleResendVerification} style={styles.resendButton}><Text style={styles.resendButtonText}>📨 Resend Verification</Text></TouchableOpacity>
                <TouchableOpacity onPress={handleLogout} style={styles.backButton}><Text style={styles.backButtonText}>← Back to Login</Text></TouchableOpacity>
            </View>
        </SafeAreaView>
    );
    if (showAdmin && isAdmin(user)) return <AdminScreen user={user} onBack={() => setShowAdmin(false)} />;

    // AR View
    if (showAR) return (
        <View style={{ flex: 1, backgroundColor: 'black' }}>
            <BodyPoseDetector width={SCREEN_WIDTH} height={SCREEN_HEIGHT} isBackCamera={cameraFacing === 'back'} onPoseDetected={handlePoseDetected} garmentUri={removedBgImage || generatedImage} />
            {renderOutfitOverlay()}
            {!isTracking && (
                <View style={styles.instructionsOverlay}>
                    <MaterialCommunityIcons name="human" size={40} color="white" style={{ marginBottom: 10 }} />
                    <Text style={styles.instructionsText}>Stand back 1-2 meters{'\n'}Keep your body visible</Text>
                </View>
            )}
            <View style={styles.arControls}>
                <TouchableOpacity onPress={toggleCamera} style={styles.arButton}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <MaterialCommunityIcons name="camera-flip" size={20} color="white" style={{ marginRight: 6 }} />
                        <Text style={styles.buttonText}>Flip</Text>
                    </View>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setShowMeasurements(p => !p)} style={styles.arButton}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <MaterialCommunityIcons name="ruler" size={20} color="white" style={{ marginRight: 6 }} />
                        <Text style={styles.buttonText}>{showMeasurements ? 'Hide' : 'Show'}</Text>
                    </View>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setShowAlignmentGuide(p => !p)} style={styles.arButton}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <MaterialCommunityIcons name="target" size={20} color="white" style={{ marginRight: 6 }} />
                        <Text style={styles.buttonText}>{showAlignmentGuide ? 'Hide' : 'Guide'}</Text>
                    </View>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setShowAR(false)} style={styles.arButtonExit}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <MaterialCommunityIcons name="close" size={20} color="white" style={{ marginRight: 4 }} />
                        <Text style={styles.buttonText}>Exit</Text>
                    </View>
                </TouchableOpacity>
            </View>
            {bodyShape && isTracking && <TouchableOpacity style={styles.bodyAnalysisFAB} onPress={() => setShowBodyAnalysis(true)}><Text style={styles.bodyAnalysisFABText}>{BODY_SHAPES[bodyShape]?.emoji} Body Analysis</Text></TouchableOpacity>}
            <Modal visible={showBodyAnalysis} transparent animationType="slide" onRequestClose={() => setShowBodyAnalysis(false)}>
                <View style={styles.modalOverlay}>
                    <View style={styles.modalCard}>
                        <View style={styles.modalHeader}><Text style={styles.modalTitle}>🧬 Body & Style Analysis</Text><TouchableOpacity onPress={() => setShowBodyAnalysis(false)}><Text style={styles.modalClose}>✕</Text></TouchableOpacity></View>
                        {bodyShape && <>
                            <View style={styles.bodyShapeCard}><Text style={styles.bodyShapeEmoji}>{BODY_SHAPES[bodyShape]?.emoji}</Text><Text style={styles.bodyShapeLabel}>{BODY_SHAPES[bodyShape]?.label} Shape</Text><Text style={styles.bodyShapeDesc}>{BODY_SHAPES[bodyShape]?.description}</Text></View>
                            <Text style={styles.sectionLabel}>💡 Style Tips</Text>
                            {BODY_SHAPES[bodyShape]?.tips.map((tip, i) => <View key={i} style={styles.tipItem}><Text style={styles.tipBullet}>•</Text><Text style={styles.tipText}>{tip}</Text></View>)}
                        </>}
                    </View>
                </View>
            </Modal>
        </View>
    );

    // Main UI
    return (
        <SafeAreaView style={styles.safeArea}>
            <StatusBar barStyle="light-content" />
            <ScrollView style={styles.scrollView} showsVerticalScrollIndicator={false}>
                <View style={styles.header}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <Image source={LOGO_MORPH} style={{ width: 44, height: 44, borderRadius: 12 }} resizeMode="contain" />
                        <View><Text style={styles.logoText}>StyleMorph</Text><Text style={styles.logoSubtext}>AR Fashion Try-On</Text></View>
                    </View>
                    <TouchableOpacity onPress={() => setShowUserMenu(!showUserMenu)} style={styles.userButton}>
                        <MaterialCommunityIcons 
                            name={isAdmin(user) ? "cog" : "account"} 
                            size={24} 
                            color="white" 
                        />
                    </TouchableOpacity>
                </View>

                {showUserMenu && (
                    <View style={styles.userMenu}>
                        <View style={styles.userMenuHeader}>
                            <View style={styles.userMenuAvatar}><Text style={styles.userMenuAvatarText}>{(user.displayName || user.email || 'U')[0].toUpperCase()}</Text></View>
                            <View><Text style={styles.userMenuName}>{user.displayName || 'User'}</Text><Text style={styles.userMenuEmail}>{user.email}</Text>{isAdmin(user) && <Text style={styles.adminBadge}>Admin</Text>}</View>
                        </View>
                        {isAdmin(user) && (
                            <TouchableOpacity style={styles.menuItem} onPress={() => { setShowUserMenu(false); setShowAdmin(true); }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                    <MaterialCommunityIcons name="view-dashboard" size={20} color="white" style={{ marginRight: 12 }} />
                                    <Text style={styles.menuItemText}>Admin Dashboard</Text>
                                </View>
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                                <MaterialCommunityIcons name="logout" size={20} color="#FF6B6B" style={{ marginRight: 8 }} />
                                <Text style={styles.logoutButtonText}>Logout</Text>
                            </View>
                        </TouchableOpacity>
                    </View>
                )}

                <View style={styles.contentContainer}>
                    {/* Design Card */}
                    <View style={styles.card}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
                            <MaterialCommunityIcons name="palette-swatch" size={22} color="#6C63FF" style={{ marginRight: 8 }} />
                            <Text style={[styles.cardTitle, { marginBottom: 0 }]}>Create Your Design</Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
                            <MaterialCommunityIcons name="hanger" size={16} color="#666" style={{ marginRight: 6 }} />
                            <Text style={[styles.infoText, { marginBottom: 0 }]}>Supports upper garments & dresses</Text>
                        </View>
                        <TouchableOpacity onPress={handleUploadDesign} style={styles.uploadButton} disabled={isRemovingBg}>
                            {isRemovingBg ? <View style={styles.loadingContainer}><ActivityIndicator color="#6C63FF" size="small" /><Text style={styles.uploadButtonText}>Processing...</Text></View>
                                : (
                                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                        <MaterialCommunityIcons name="folder-image" size={22} color="#6C63FF" style={{ marginRight: 10 }} />
                                        <Text style={styles.uploadButtonText}>Upload Your Own Design</Text>
                                    </View>
                                )}
                        </TouchableOpacity>
                        <View style={styles.orDivider}><View style={styles.dividerLine} /><Text style={styles.dividerText}>or generate with AI</Text><View style={styles.dividerLine} /></View>
                        <Text style={styles.label}>Design Description</Text>
                        <TextInput value={prompt} onChangeText={setPrompt} placeholder="Describe your t-shirt design..." placeholderTextColor="#555" multiline numberOfLines={3} style={styles.textInput} />
                        <Text style={styles.label}>Style</Text>
                        <View style={styles.tagContainer}>
                            {stylesList.map(s => <TouchableOpacity key={s.id} onPress={() => setSelectedStyle(s.id)} style={[styles.tag, selectedStyle === s.id ? styles.tagSelected : styles.tagDefault]}><Text style={{ color: 'white', fontWeight: '600', fontSize: 13 }}>{s.label}</Text></TouchableOpacity>)}
                        </View>
                        <Text style={styles.label}>Quick Prompts</Text>
                        <View style={styles.tagContainer}>
                            {quickPrompts.map((qp, i) => <TouchableOpacity key={i} onPress={() => setPrompt(qp)} style={styles.quickPromptTag}><Text style={{ color: '#bbb', fontSize: 12 }}>{qp}</Text></TouchableOpacity>)}
                        </View>
                        <TouchableOpacity onPress={generateDesign} disabled={isGenerating || !prompt.trim()} style={[styles.generateButton, isGenerating || !prompt.trim() ? styles.buttonDisabled : styles.generateButtonEnabled]}>
                            {isGenerating ? (
                                <View style={styles.loadingContainer}>
                                    <ActivityIndicator color="white" />
                                    <Text style={styles.buttonText}>{isRemovingBg ? 'Removing Background...' : 'Generating Design...'}</Text>
                                </View>
                            ) : (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                    <MaterialCommunityIcons name="creation" size={24} color="white" />
                                    <Text style={styles.buttonText}>Generate Design</Text>
                                </View>
                            )}
                        </TouchableOpacity>
                    </View>

                    {/* Preview Card */}
                    <View style={styles.card}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
                            <MaterialCommunityIcons name="tshirt-crew" size={22} color="#6C63FF" style={{ marginRight: 8 }} />
                            <Text style={[styles.cardTitle, { marginBottom: 0 }]}>Design Preview</Text>
                        </View>
                        {generatedImage ? <>
                            {uploadedDesign && (
                                <View style={[styles.uploadedBadge, { flexDirection: 'row', alignItems: 'center' }]}>
                                    <MaterialCommunityIcons name="file-image" size={14} color="white" style={{ marginRight: 4 }} />
                                    <Text style={styles.uploadedBadgeText}>Your Upload</Text>
                                </View>
                            )}
                            <View style={styles.previewBox}><Image source={{ uri: generatedImage }} style={{ width: '100%', height: '100%' }} resizeMode="contain" /></View>
                            <TouchableOpacity onPress={handleTryAR} style={styles.tryArButton}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                                    <MaterialCommunityIcons name="camera" size={20} color="white" style={{ marginRight: 8 }} />
                                    <Text style={styles.buttonText}>Try in AR (Real-Time)</Text>
                                </View>
                            </TouchableOpacity>
                        </> : (
                            <View style={styles.previewBox}>
                                <MaterialCommunityIcons name="tshirt-crew" size={60} color="#2A2A2A" />
                                <Text style={{ color: '#555', marginTop: 12 }}>Generate or upload a design</Text>
                            </View>
                        )}
                    </View>

                    {/* Style Suggestions */}
                    {styleSuggestions.length > 0 && (
                        <View style={styles.card}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                            <MaterialCommunityIcons name="lightbulb-on" size={22} color="#6C63FF" style={{ marginRight: 8 }} />
                            <Text style={[styles.cardTitle, { marginBottom: 0 }]}>Recommended Styles</Text>
                        </View>
                            <Text style={styles.infoText}>Based on your prompt — tap to apply</Text>
                            {styleSuggestions.map(s => (
                                <TouchableOpacity key={s.id} style={styles.suggestionItem} onPress={() => { setSelectedStyle(s.id); Alert.alert('Style Applied', `"${s.label}" selected! Tap Generate to apply.`); }}>
                                    <Text style={styles.suggestionEmoji}>{s.emoji}</Text>
                                    <View style={{ flex: 1 }}><Text style={styles.suggestionLabel}>{s.label}</Text><Text style={styles.suggestionDesc}>{s.desc}</Text></View>
                                    <Text style={styles.suggestionArrow}>›</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    )}

                    {/* Body Analysis */}
                    {bodyShape && (
                        <View style={[styles.card, { borderWidth: 1, borderColor: '#6C63FF33' }]}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
                                <MaterialCommunityIcons name="human-male-height" size={22} color="#6C63FF" style={{ marginRight: 8 }} />
                                <Text style={[styles.cardTitle, { marginBottom: 0 }]}>Body & Style Analysis</Text>
                            </View>
                            <View style={styles.bodyShapeRow}>
                                <Text style={styles.bodyShapeEmoji}>{BODY_SHAPES[bodyShape]?.emoji}</Text>
                                <View style={{ flex: 1 }}><Text style={styles.bodyShapeLabel}>{BODY_SHAPES[bodyShape]?.label} Shape</Text><Text style={styles.bodyShapeDesc}>{BODY_SHAPES[bodyShape]?.description}</Text></View>
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12, marginBottom: 8 }}>
                                <MaterialCommunityIcons name="auto-fix" size={16} color="#A78BFA" style={{ marginRight: 6 }} />
                                <Text style={[styles.sectionLabel, { marginTop: 0, marginBottom: 0 }]}>Style Tips</Text>
                            </View>
                            {BODY_SHAPES[bodyShape]?.tips.map((tip, i) => <View key={i} style={styles.tipItem}><Text style={styles.tipBullet}>•</Text><Text style={styles.tipText}>{tip}</Text></View>)}
                        </View>
                    )}
                </View>
            </ScrollView>

            {/* Photo Picker Modal */}
            <Modal visible={showPhotoPicker} transparent animationType="slide" onRequestClose={() => setShowPhotoPicker(false)}>
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalCard, { height: '80%' }]}>
                        <View style={styles.modalHeader}>
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <MaterialCommunityIcons name="image-multiple" size={24} color="#6C63FF" style={{ marginRight: 10 }} />
                                <Text style={styles.modalTitle}>Select a Photo</Text>
                            </View>
                            <TouchableOpacity onPress={() => setShowPhotoPicker(false)}>
                                <Text style={styles.modalClose}>✕</Text>
                            </TouchableOpacity>
                        </View>
                        {galleryLoading && galleryPhotos.length === 0 ? (
                            <View style={{ flex: 1, justifyContent: 'center' }}>
                                <ActivityIndicator size="large" color="#6C63FF" />
                            </View>
                        ) : (
                            <FlatList
                                data={galleryPhotos}
                                keyExtractor={(item) => item.id}
                                numColumns={3}
                                renderItem={({ item }) => (
                                    <TouchableOpacity 
                                        style={styles.photoGridItem} 
                                        onPress={() => handleSelectPhoto(item)}
                                    >
                                        <Image 
                                            source={{ uri: item.uri }} 
                                            style={styles.photoThumb} 
                                        />
                                    </TouchableOpacity>
                                )}
                                onEndReached={loadMorePhotos}
                                onEndReachedThreshold={0.5}
                                ListFooterComponent={galleryLoading ? <ActivityIndicator style={{ margin: 10 }} color="#6C63FF" /> : null}
                            />
                        )}
                    </View>
                </View>
            </Modal>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: '#0D0D0D' },
    scrollView: { paddingHorizontal: 16 },
    header: { marginVertical: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    logoIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#6C63FF', justifyContent: 'center', alignItems: 'center' },
    logoText: { fontSize: 20, fontWeight: 'bold', color: 'white' },
    logoSubtext: { fontSize: 11, color: '#555' },
    userButton: { backgroundColor: '#1A1A1A', width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#2A2A2A' },
    userMenu: { backgroundColor: '#1A1A1A', borderRadius: 16, marginBottom: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#2A2A2A' },
    userMenuHeader: { padding: 16, borderBottomWidth: 1, borderBottomColor: '#2A2A2A', flexDirection: 'row', alignItems: 'center', gap: 12 },
    userMenuAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#6C63FF33', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#6C63FF' },
    userMenuAvatarText: { color: '#6C63FF', fontWeight: 'bold', fontSize: 18 },
    userMenuName: { color: 'white', fontSize: 16, fontWeight: 'bold' },
    userMenuEmail: { color: '#666', fontSize: 13 },
    adminBadge: { backgroundColor: '#6C63FF22', color: '#6C63FF', fontSize: 11, fontWeight: 'bold', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, marginTop: 4, alignSelf: 'flex-start', borderWidth: 1, borderColor: '#6C63FF' },
    menuItem: { padding: 16, borderBottomWidth: 1, borderBottomColor: '#2A2A2A' },
    menuItemText: { color: 'white', fontWeight: '600' },
    logoutButton: { padding: 16 },
    logoutButtonText: { color: '#FF6B6B', fontSize: 14, fontWeight: 'bold', textAlign: 'center' },
    contentContainer: { marginBottom: 40 },
    card: { backgroundColor: '#1A1A1A', borderRadius: 16, padding: 16, marginBottom: 16 },
    cardTitle: { fontSize: 18, fontWeight: 'bold', color: 'white', marginBottom: 6 },
    infoText: { color: '#555', fontSize: 12, marginBottom: 12, fontStyle: 'italic' },
    label: { color: '#999', marginTop: 12, marginBottom: 6, fontSize: 13, fontWeight: '600' },
    uploadButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#6C63FF1A', borderWidth: 1.5, borderColor: '#6C63FF', borderStyle: 'dashed', borderRadius: 12, padding: 14, marginBottom: 4 },
    uploadButtonIcon: { fontSize: 20 },
    uploadButtonText: { color: '#6C63FF', fontWeight: '700', fontSize: 14 },
    uploadedBadge: { alignSelf: 'flex-start', backgroundColor: '#6C63FF22', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, marginBottom: 8, borderWidth: 1, borderColor: '#6C63FF55' },
    uploadedBadgeText: { color: '#A78BFA', fontSize: 12, fontWeight: '600' },
    orDivider: { flexDirection: 'row', alignItems: 'center', marginVertical: 14, gap: 8 },
    dividerLine: { flex: 1, height: 1, backgroundColor: '#2A2A2A' },
    dividerText: { color: '#444', fontSize: 12 },
    textInput: { backgroundColor: '#111', color: 'white', borderRadius: 10, padding: 12, minHeight: 70, borderWidth: 1, borderColor: '#2A2A2A', fontSize: 14 },
    tagContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 4 },
    tag: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
    tagSelected: { backgroundColor: '#6C63FF' },
    tagDefault: { backgroundColor: '#2A2A2A' },
    quickPromptTag: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: '#222', borderWidth: 1, borderColor: '#333' },
    generateButton: { marginTop: 16, padding: 14, borderRadius: 12, alignItems: 'center' },
    generateButtonEnabled: { backgroundColor: '#6C63FF' },
    buttonDisabled: { backgroundColor: '#222' },
    buttonText: { color: 'white', fontWeight: 'bold', fontSize: 15 },
    loadingContainer: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    previewBox: { width: '100%', height: 280, backgroundColor: '#111', borderRadius: 12, justifyContent: 'center', alignItems: 'center', overflow: 'hidden', marginBottom: 12 },
    tryArButton: { marginTop: 4, backgroundColor: '#6C63FF', padding: 14, borderRadius: 12, alignItems: 'center' },
    suggestionItem: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#111', borderRadius: 12, padding: 12, marginBottom: 8, gap: 12 },
    suggestionEmoji: { fontSize: 28 },
    suggestionLabel: { color: 'white', fontWeight: '700', fontSize: 15 },
    suggestionDesc: { color: '#666', fontSize: 12, marginTop: 2 },
    suggestionArrow: { color: '#6C63FF', fontSize: 24, fontWeight: 'bold' },
    bodyShapeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#111', borderRadius: 12, padding: 14, marginBottom: 12 },
    bodyShapeEmoji: { fontSize: 36, textAlign: 'center', marginBottom: 4 },
    bodyShapeLabel: { color: '#A78BFA', fontSize: 16, fontWeight: 'bold' },
    bodyShapeDesc: { color: '#666', fontSize: 13, marginTop: 2 },
    bodyShapeCard: { backgroundColor: '#111', borderRadius: 12, padding: 16, alignItems: 'center', marginBottom: 16 },
    sectionLabel: { color: '#555', fontSize: 12, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 8 },
    tipItem: { flexDirection: 'row', gap: 8, marginBottom: 6 },
    tipBullet: { color: '#6C63FF', fontSize: 16, fontWeight: 'bold' },
    tipText: { color: '#bbb', flex: 1, fontSize: 14 },
    arControls: { position: 'absolute', bottom: 36, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center', paddingHorizontal: 12, zIndex: 20 },
    arButton: { backgroundColor: 'rgba(0,0,0,0.75)', padding: 10, borderRadius: 20, minWidth: 68, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
    arButtonExit: { backgroundColor: 'rgba(255,50,50,0.75)', padding: 12, borderRadius: 20, minWidth: 80, alignItems: 'center' },
    trackingIndicator: { position: 'absolute', top: 60, left: 16, flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.8)', padding: 10, borderRadius: 20, zIndex: 20 },
    trackingDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF6B6B', marginRight: 6 },
    trackingActive: { backgroundColor: '#00C9A7' },
    trackingText: { color: 'white', fontSize: 12, fontWeight: 'bold' },
    instructionsOverlay: { position: 'absolute', top: '30%', left: 24, right: 24, backgroundColor: 'rgba(0,0,0,0.8)', padding: 20, borderRadius: 16, alignItems: 'center', zIndex: 20 },
    instructionsEmoji: { fontSize: 40, marginBottom: 10 },
    instructionsText: { color: 'white', fontSize: 16, textAlign: 'center', lineHeight: 26 },
    alignmentGuide: { position: 'absolute', top: 100, left: 24, right: 24, bottom: 140, zIndex: 10, justifyContent: 'flex-end', alignItems: 'center' },
    aC: { position: 'absolute', width: 24, height: 24, borderColor: '#6C63FF' },
    aTL: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 4 },
    aTR: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 4 },
    aBL: { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 4 },
    aBR: { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 4 },
    alignBadge: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, marginBottom: 8 },
    alignBadgeText: { color: 'white', fontSize: 13, fontWeight: 'bold' },
    measurementsPanel: { position: 'absolute', top: 60, right: 16, backgroundColor: 'rgba(0,0,0,0.85)', padding: 12, borderRadius: 14, zIndex: 20, minWidth: 175, borderWidth: 1, borderColor: 'rgba(108,99,255,0.4)' },
    measurementsPanelTitle: { color: '#A78BFA', fontSize: 12, fontWeight: 'bold', marginBottom: 8 },
    measurementRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
    measurementLabel: { color: '#888', fontSize: 11 },
    measurementValue: { color: 'white', fontSize: 11, fontWeight: '700' },
    confidenceBar: { width: 60, height: 6, backgroundColor: '#333', borderRadius: 3, overflow: 'hidden' },
    confidenceFill: { height: '100%', borderRadius: 3 },
    bodyAnalysisFAB: { position: 'absolute', top: SCREEN_HEIGHT * 0.45, left: 16, backgroundColor: '#6C63FFCC', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, zIndex: 20 },
    bodyAnalysisFABText: { color: 'white', fontSize: 12, fontWeight: 'bold' },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'flex-end' },
    modalCard: { backgroundColor: '#1A1A1A', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: '75%' },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
    modalTitle: { color: 'white', fontSize: 18, fontWeight: 'bold' },
    modalClose: { color: '#666', fontSize: 22 },
    verificationContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
    verificationEmoji: { fontSize: 80, marginBottom: 24 },
    verificationTitle: { fontSize: 24, fontWeight: 'bold', color: 'white', marginBottom: 16, textAlign: 'center' },
    verificationText: { fontSize: 16, color: '#999', textAlign: 'center', marginBottom: 8 },
    verificationEmail: { fontSize: 16, color: '#6C63FF', fontWeight: 'bold', marginBottom: 16, textAlign: 'center' },
    verificationInstructions: { fontSize: 14, color: '#999', textAlign: 'center', marginBottom: 32, lineHeight: 20, paddingHorizontal: 16 },
    verificationButton: { backgroundColor: '#6C63FF', padding: 16, borderRadius: 12, width: '100%', alignItems: 'center', marginBottom: 12 },
    resendButton: { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#6C63FF', padding: 16, borderRadius: 12, width: '100%', alignItems: 'center', marginBottom: 24 },
    resendButtonText: { color: '#6C63FF', fontSize: 16, fontWeight: 'bold' },
    backButton: { padding: 12 },
    backButtonText: { color: '#555', fontSize: 14 },
    photoGridItem: { width: SCREEN_WIDTH / 3 - 2, height: SCREEN_WIDTH / 3 - 2, margin: 1 },
    photoThumb: { width: '100%', height: '100%' },
});