// BodyPoseDetector.js
import React from 'react';
import { WebView } from 'react-native-webview';

const BodyPoseDetector = ({ 
  width = 200, 
  height = 200,
  isBackCamera = false,
  flipHorizontal = true,
  onPoseDetected,
  isFullScreen = false,
  enableDrawing = false,
  minDetectionConfidence = 0.5,
  minTrackingConfidence = 0.5
}) => {
  
  // --- IMPORTANT: Deploy the HTML artifact to Vercel/Netlify and use that URL ---
  // This should point to the HTML file with MediaPipe Pose detection
  const bodyPoseWebAppUrl = 'https://body-pose-detector.vercel.app/';

  const queryParams = new URLSearchParams();
  if (isBackCamera !== undefined) queryParams.append('isBackCamera', isBackCamera.toString());
  if (flipHorizontal !== undefined) queryParams.append('flipHorizontal', flipHorizontal.toString());
  if (isFullScreen !== undefined) queryParams.append('isFullScreen', isFullScreen.toString());
  if (enableDrawing !== undefined) queryParams.append('enableDrawing', enableDrawing.toString());
  if (minDetectionConfidence !== undefined) queryParams.append('minDetectionConfidence', minDetectionConfidence.toString());
  if (minTrackingConfidence !== undefined) queryParams.append('minTrackingConfidence', minTrackingConfidence.toString());

  const sourceUri = `${bodyPoseWebAppUrl}?${queryParams.toString()}`;

  return (
    <WebView
      source={{ uri: sourceUri }}
      style={{
        width: isFullScreen && width ? width : width,
        height: isFullScreen && height ? height : height,
      }}
      javaScriptEnabled={true}
      domStorageEnabled={true}
      allowsInlineMediaPlayback={true}
      mediaPlaybackRequiresUserAction={false}
      originWhitelist={['*']}
      onMessage={(event) => {
        try {
          const poseData = JSON.parse(event.nativeEvent.data);
          if (poseData.error) {
            console.error("Error from WebView:", poseData.error);
            return;
          }
          if (onPoseDetected) {
            onPoseDetected(poseData);
          }
        } catch (e) {
          console.error('Error parsing pose data:', e);
          console.error('Received data:', event.nativeEvent.data);
        }
      }}
      onError={(syntheticEvent) => {
        const { nativeEvent } = syntheticEvent;
        console.warn('WebView error: ', nativeEvent);
      }}
      onHttpError={(syntheticEvent) => {
        const { nativeEvent } = syntheticEvent;
        console.warn('WebView HTTP error: ', nativeEvent.statusCode, nativeEvent.url);
      }}
    />
  );
};

export default BodyPoseDetector;