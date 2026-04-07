// firebaseConfig.js
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAnalytics } from "firebase/analytics";
import { initializeApp } from 'firebase/app';
import { getReactNativePersistence, initializeAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Replace with your Firebase project configuration
// Get this from Firebase Console -> Project Settings -> Your Apps
const firebaseConfig = {
  apiKey: "AIzaSyC2QtwoUIMiYMCvDEYwH2WTgiBUvLgk0CY",
  authDomain: "style-morph123123.firebaseapp.com",
  projectId: "style-morph123123",
  storageBucket: "style-morph123123.firebasestorage.app",
  messagingSenderId: "1068842907312",
  appId: "1:1068842907312:web:2e6a1dac0e6598145cad75",
  measurementId: "G-1XZKNDW9K9"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Auth with AsyncStorage persistence for React Native
const auth = initializeAuth(app, {
  persistence: getReactNativePersistence(AsyncStorage)
});

// Initialize Firestore (for storing user data)
const db = getFirestore(app);
const analytics = getAnalytics(app);

export { auth, db };
