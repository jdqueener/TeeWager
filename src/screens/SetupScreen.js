import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView,
  StyleSheet, Switch, Modal, FlatList, ActivityIndicator, Platform, Linking, Image, Alert, TouchableWithoutFeedback,
} from 'react-native';
const ImagePicker = Platform.OS !== 'web' ? require('expo-image-picker') : null;
import { useGame } from '../context/GameContext';
import { BEAN_DEFS, DEFAULT_PARS, beanLabel, SCRAMBLE_GROUP_BEAN_IDS } from '../utils/beans';
import { colors, spacing, radius, shadow } from '../utils/theme';
import PaywallModal from '../components/PaywallModal';
import ProBanner from '../components/ProBanner';
import NativeSelect from '../components/NativeSelect';
import AccountMenu from '../components/AccountMenu';
import AuthScreen from './AuthScreen';
import OnboardingScreen from './OnboardingScreen';
import QRWelcomeScreen from './QRWelcomeScreen';
import LastRoundScreen from './LastRoundScreen';
import { getReferral } from '../utils/referral';
import { formatCourseTitle } from '../utils/courseTitle';
import { loadSavedPlayers, savePlayer, deleteSavedPlayer, hasOnboarded, setOnboarded, loadGuestFlag, saveGuestFlag, clearGuestFlag, saveCustomDefs, loadBeanPreferences, saveBeanPreferences } from '../utils/storage';
import { useAuth } from '../context/AuthContext';
import {
  searchCoursesByName,
  searchCoursesByLocation,
  getCourseDetails,
  getAvailableTees,
  getRecentCourses,
  addRecentCourse,
  removeRecentCourse,
} from '../utils/courseApi';
import { searchCustomCourses, saveCustomCourse, parseScorecardImage } from '../utils/customCourseApi';

const MAX_FREE_PLAYERS = 4;
const MAX_PRO_PLAYERS  = 5;
const HERO_SETUP_RATIO = 1572 / 1001;
const TEE_COLORS = { Blue: '#1a6fb5', White: '#e0e0e0', Red: '#c0392b', Gold: '#B8860B', Black: '#222', Green: '#1A4A2E' };

// Brief explanations shown by the "?" badge on each Game mode button.
// Each game's format options are listed inside its own popup.
const INFO_CONTENT = {
  beans: {
    title: '🫘 Beans',
    desc: 'Earn "beans" for skins, birdies, long drive, closest-to-pin, and more. Settle up in dollars per bean at the end of the round.',
    formats: [
      { label: '👤 Individual', desc: 'Every player enters their own score and earns beans on their own.' },
      { label: '🎯 Scramble', desc: 'Players share one score per hole — either the whole group, or two 2-player teams. Some beans (like Long Drive and KP) are still tracked per player.' },
    ],
  },
  nassau: {
    title: '⛳ Nassau',
    desc: 'A classic golf bet — three separate wagers: front 9, back 9, and the full 18.',
    formats: [
      { label: '👤 Individual — Match Play', desc: 'Every player competes against every other player, hole-by-hole. Works for 2-5 players, with presses available between any pair once they\'re 2 down.' },
      { label: '👤 Individual — Stroke Play', desc: 'Every player competes on their own — lowest total strokes wins each leg. Works for 2-5 players. No presses.' },
      { label: '👥 2v2 Teams', desc: 'Split into two teams of 2. Best Ball or Scramble — team vs. team, hole-by-hole, with presses.' },
    ],
  },
};

// Shared 2v2 team-assignment picker — used for both Nassau Teams and Beans team scramble,
// so the two-slot swap logic (and its selects) only live in one place.
function TeamAssignmentPicker({ names, teamAssign, setTeamAssign }) {
  const playerOptions = names.slice(0, 4).map((n, i) => ({ label: n.trim() || `Player ${i + 1}`, value: i }));
  const teamAIdxs = [0,1,2,3].filter(i => teamAssign[i] === 0);
  const teamBIdxs = [0,1,2,3].filter(i => teamAssign[i] === 1);
  // each team has 2 slots; pad with fallback so selects always have a value
  const slots = [
    teamAIdxs[0] ?? 0, teamAIdxs[1] ?? 1,
    teamBIdxs[0] ?? 2, teamBIdxs[1] ?? 3,
  ];

  function pickPlayer(slotIdx, newPi) {
    // slotIdx 0,1 = Team A slots; 2,3 = Team B slots
    const oldPi = slots[slotIdx];
    if (oldPi === newPi) return;
    // find the slot currently holding newPi and swap
    const swapSlot = slots.findIndex(v => v === newPi);
    const newSlots = [...slots];
    newSlots[slotIdx] = newPi;
    if (swapSlot >= 0) newSlots[swapSlot] = oldPi;
    // rebuild teamAssign: slots 0,1 → team 0; slots 2,3 → team 1
    const next = [0,0,0,0];
    next[newSlots[0]] = 0; next[newSlots[1]] = 0;
    next[newSlots[2]] = 1; next[newSlots[3]] = 1;
    setTeamAssign(next);
  }

  const sel = { fontSize: 15, padding: '8px', borderRadius: 8, border: '1px solid #ccc', width: '100%', marginBottom: 8, backgroundColor: '#fff', cursor: 'pointer' };

  return (
    <>
      <Text style={styles.label}>Team Assignment</Text>
      <View style={styles.teamGrid}>
        <View style={[styles.teamColumn, styles.teamColumnA]}>
          <Text style={[styles.teamColumnHeader, { color: colors.green }]}>Team A</Text>
          {[0, 1].map(slot => (
            Platform.OS === 'web' ? (
              <select key={slot} value={slots[slot]} onChange={e => pickPlayer(slot, Number(e.target.value))} style={sel}>
                {playerOptions.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
              </select>
            ) : (
              <NativeSelect key={slot} value={slots[slot]} options={playerOptions} onChange={v => pickPlayer(slot, v)} />
            )
          ))}
        </View>
        <View style={[styles.teamColumn, styles.teamColumnB]}>
          <Text style={[styles.teamColumnHeader, { color: colors.teamBlue }]}>Team B</Text>
          {[2, 3].map(slot => (
            Platform.OS === 'web' ? (
              <select key={slot} value={slots[slot]} onChange={e => pickPlayer(slot, Number(e.target.value))} style={sel}>
                {playerOptions.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
              </select>
            ) : (
              <NativeSelect key={slot} value={slots[slot]} options={playerOptions} onChange={v => pickPlayer(slot, v)} />
            )
          ))}
        </View>
      </View>
      <Text style={styles.fieldHint}>Assign 2 players to each team.</Text>
    </>
  );
}

export default function SetupScreen() {
  const { state, dispatch, pro, setPro, canPlay, roundsLeft, lastRound } = useGame();
  const [trialExpiredVisible, setTrialExpiredVisible] = useState(false);
  const [viewingLastRound, setViewingLastRound] = useState(false);
  const [heroWidth, setHeroWidth] = useState(0);
  const [playerCount, setPlayerCount] = useState(2);
  const [holeCount, setHoleCount] = useState(18);
  const [nineChoice, setNineChoice] = useState('front'); // 'front' | 'back'
  const [names, setNames] = useState(['', '', '', '', '']);
  const [gameMode, setGameMode] = useState('beans'); // 'beans' | 'nassau'
  const [nassauStake, setNassauStake] = useState('5.00');
  const [nassauFormat, setNassauFormat] = useState('individual'); // 'individual' | 'teams'
  const [nassauScoring, setNassauScoring] = useState('match'); // individual only: 'match' | 'stroke'
  const [teamSubFormat, setTeamSubFormat] = useState('match-play'); // 'match-play' | 'scramble'
  const [teamAssign, setTeamAssign] = useState([0, 0, 1, 1]); // team index per player slot
  const [beansFormat, setBeansFormat] = useState('individual'); // 'individual' | 'scramble'
  const [beansScrambleMode, setBeansScrambleMode] = useState('group'); // 'group' | 'teams'
  const [beanValue, setBeanValue] = useState('1.00');
  const [infoModal, setInfoModal] = useState(null); // { title, items } or null
  const [enabledBeans, setEnabledBeans] = useState(
    new Set(BEAN_DEFS.map(b => b.id))
  );
  // Once a bean preference is saved, the full toggle list collapses behind a
  // summary on future visits (fewer things to re-configure every round) —
  // "Adjust" re-expands it.
  const [beanPrefsSaved, setBeanPrefsSaved] = useState(false);
  const [beanListExpanded, setBeanListExpanded] = useState(true);
  // Seeded from state.customBeans (restored on app load from storage.js's
  // saveCustomDefs/loadCustomDefs, or carried over from the just-finished
  // round) — otherwise a custom bean only ever lived for a single round
  // before vanishing, since this screen always started from an empty list.
  const [customBeans, setCustomBeans] = useState(() => state.customBeans || []);
  const [pressEnabled, setPressEnabled] = useState(false);
  const [pressMode, setPressMode] = useState('anytime');
  const [spotsEnabled, setSpotsEnabled] = useState(false);
  const [spots, setSpots] = useState([0, 0, 0, 0, 0]);
  const [ldCarryoverEnabled, setLdCarryoverEnabled] = useState(true);
  const [kpCarryoverEnabled, setKpCarryoverEnabled] = useState(true);
  const { user } = useAuth();
  const [paywallVisible, setPaywallVisible] = useState(false);

  // Read ?mode= or a /signup, /signin path from the URL on web to auto-open
  // auth in the correct tab — e.g. a reviewer or marketing link landing on
  // teewager.io/signup should open the signup form, not the guest setup flow.
  const urlMode = (() => {
    if (Platform.OS !== 'web') return null;
    try {
      const qp = (new URLSearchParams(window.location.search)).get('mode');
      if (qp) return qp;
      const path = window.location.pathname.replace(/\/+$/, '');
      if (path === '/signup' || path === '/app/signup') return 'signup';
      if (path === '/signin' || path === '/app/signin') return 'signin';
      return null;
    } catch { return null; }
  })();
  const isGuest = () => { try { return sessionStorage.getItem('tw_guest') === '1'; } catch { return false; } };
  const setGuest = () => { try { sessionStorage.setItem('tw_guest', '1'); } catch {} };
  const clearGuest = () => { try { sessionStorage.removeItem('tw_guest'); } catch {} };
  const [guestMode, setGuestMode] = useState(isGuest);
  const guestModeRef = useRef(isGuest());
  const mountedRef = useRef(false);
  const [authVisible, setAuthVisible] = useState(() => !user && !isGuest() || urlMode === 'signin' || urlMode === 'signup');
  const [authInitialMode, setAuthInitialMode] = useState(urlMode === 'signup' ? 'signup' : 'signin');
  const [onboardingVisible, setOnboardingVisible] = useState(false);
  // A partner course's QR code (?ref=) lands here as a brand-new web visitor
  // — lead with "download the app" instead of the normal sign-up/sign-in
  // prompt, unless they followed an explicit /signup or /signin link instead.
  const [qrWelcomeVisible, setQrWelcomeVisible] = useState(() =>
    Platform.OS === 'web' && !!getReferral() && !user && !isGuest() && urlMode !== 'signin' && urlMode !== 'signup'
  );

  // Persist "continue as guest" so it's remembered across app launches —
  // sessionStorage (web) has no native equivalent, so native uses AsyncStorage
  function markGuest() {
    guestModeRef.current = true;
    setGuestMode(true);
    if (Platform.OS === 'web') setGuest();
    else saveGuestFlag().catch(() => {});
  }

  // On native first launch, show onboarding before auth
  useEffect(() => {
    if (Platform.OS === 'web') return;
    hasOnboarded().then(done => {
      if (!done && !user) setOnboardingVisible(true);
    });
  }, []);

  // Native: restore a previously-chosen guest mode (persisted via AsyncStorage)
  useEffect(() => {
    if (Platform.OS === 'web') return;
    loadGuestFlag().then(saved => {
      if (saved) {
        guestModeRef.current = true;
        setGuestMode(true);
        setAuthVisible(false);
      }
    });
  }, []);

  // Restore a saved bean preference, if one exists, and collapse the full
  // toggle list behind a summary — it only shows expanded on a visit where
  // nothing's been saved yet, or when "Adjust" is tapped.
  useEffect(() => {
    loadBeanPreferences().then(saved => {
      if (saved && saved.length) {
        const standardIds = new Set(BEAN_DEFS.map(b => b.id));
        setEnabledBeans(new Set(saved.filter(id => standardIds.has(id))));
        setBeanPrefsSaved(true);
        setBeanListExpanded(false);
      }
    });
  }, []);

  function handleOnboardingDone(intent) {
    setOnboarded();
    setOnboardingVisible(false);
    if (intent === 'guest') {
      markGuest();
    } else if (intent === 'signup') {
      setAuthInitialMode('signup');
      setAuthVisible(true);
    } else if (intent === 'signin') {
      setAuthInitialMode('signin');
      setAuthVisible(true);
    }
  }

  // Close auth modal on sign-in; reopen on sign-out unless guest
  useEffect(() => {
    if (!mountedRef.current) { mountedRef.current = true; return; }
    if (user) {
      setAuthVisible(false);
      // A real sign-in supersedes any earlier "continue as guest" choice —
      // clear it so a later sign-out correctly reopens the auth screen
      // instead of silently dropping back into guest mode.
      if (guestModeRef.current) {
        guestModeRef.current = false;
        setGuestMode(false);
        if (Platform.OS === 'web') clearGuest();
        else clearGuestFlag().catch(() => {});
      }
    } else if (!guestModeRef.current) {
      setAuthInitialMode('signin');
      setAuthVisible(true);
    }
  }, [user]);
  const [savedPlayers, setSavedPlayers] = useState([]);
  const [pickerIdx, setPickerIdx] = useState(null);
  const [savePrompt, setSavePrompt] = useState(null);

  // Course state
  const [courseQuery, setCourseQuery] = useState('');
  const [courseResults, setCourseResults] = useState([]);
  const [courseLoading, setCourseLoading] = useState(false);
  const [courseError, setCourseError] = useState('');
  const [selectedCourse, setSelectedCourse] = useState(null); // { id, name }
  const [availableTees, setAvailableTees] = useState([]);
  const [selectedTee, setSelectedTee] = useState('');
  const [loadedCourse, setLoadedCourse] = useState(null); // full course detail
  const [recentCourses, setRecentCourses] = useState([]);
  const [showCourseModal, setShowCourseModal] = useState(false);
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [manualCourseName, setManualCourseName] = useState('');
  const [manualPars, setManualPars] = useState(DEFAULT_PARS.slice(0, 9).map((p, i) => ({ number: i + 1, par: p, yardage: 0 })));
  const [photoLoading, setPhotoLoading] = useState(false);

  // Resize manual par grid when holeCount changes
  useEffect(() => {
    setManualPars(Array.from({ length: holeCount }, (_, i) => ({ number: i + 1, par: DEFAULT_PARS[i] ?? 4, yardage: 0 })));
  }, [holeCount]);

  const maxPlayers = pro ? MAX_PRO_PLAYERS : MAX_FREE_PLAYERS;

  useEffect(() => {
    loadSavedPlayers().then(setSavedPlayers);
    getRecentCourses().then(setRecentCourses);
  }, []);

  // Load tees when a course is selected
  useEffect(() => {
    if (!selectedCourse) return;
    getAvailableTees(selectedCourse.id)
      .then(tees => {
        setAvailableTees(tees);
        setSelectedTee(tees[0] ?? '');
      })
      .catch(() => setAvailableTees([]));
  }, [selectedCourse]);

  // Load full course detail when tee is selected
  useEffect(() => {
    if (!selectedCourse || !selectedTee) return;
    getCourseDetails(selectedCourse.id, selectedTee)
      .then(setLoadedCourse)
      .catch(() => setLoadedCourse(null));
  }, [selectedCourse, selectedTee]);

  async function searchByName() {
    if (!courseQuery.trim()) return;
    setCourseLoading(true);
    setCourseError('');
    try {
      const [apiResults, customResults] = await Promise.allSettled([
        searchCoursesByName(courseQuery.trim()),
        searchCustomCourses(courseQuery.trim()),
      ]);
      const combined = [
        ...(apiResults.status === 'fulfilled' ? apiResults.value : []),
        ...(customResults.status === 'fulfilled' ? customResults.value : []),
      ];
      setCourseResults(combined);
      if (!combined.length) setCourseError('no_results');
    } catch (e) {
      setCourseError(`Search failed: ${e.message}. Try a different name.`);
    } finally {
      setCourseLoading(false);
    }
  }

  async function searchByLocation() {
    if (Platform.OS === 'web') {
      // Use browser geolocation on web
      if (!navigator.geolocation) { setCourseError('Location not supported in this browser.'); return; }
      setCourseLoading(true);
      setCourseError('');
      navigator.geolocation.getCurrentPosition(
        async pos => {
          try {
            const results = await searchCoursesByLocation(pos.coords.latitude, pos.coords.longitude);
            setCourseResults(results);
            if (!results.length) setCourseError('No nearby courses found.');
          } catch { setCourseError('Location search failed.'); }
          finally { setCourseLoading(false); }
        },
        () => { setCourseError('Location access denied.'); setCourseLoading(false); }
      );
    } else {
      try {
        const Location = require('expo-location');
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') { setCourseError('Location permission denied.'); return; }
        setCourseLoading(true);
        setCourseError('');
        const pos = await Location.getCurrentPositionAsync({});
        const results = await searchCoursesByLocation(pos.coords.latitude, pos.coords.longitude);
        setCourseResults(results);
        if (!results.length) setCourseError('No nearby courses found.');
      } catch { setCourseError('Location search failed.'); }
      finally { setCourseLoading(false); }
    }
  }

  function selectCourse(course) {
    if (course.custom && course.holes?.length) {
      // Custom course already has full hole data — load it directly
      const totalPar = course.holes.reduce((s, h) => s + (h.par ?? 4), 0);
      setLoadedCourse({ id: course.id, name: course.name, tee: '', totalPar, holes: course.holes, custom: true });
      setSelectedCourse(course);
    } else {
      setSelectedCourse(course);
      setLoadedCourse(null);
    }
    setShowCourseModal(false);
    setCourseResults([]);
    setCourseError('');
  }

  function clearCourse() {
    setSelectedCourse(null);
    setLoadedCourse(null);
    setAvailableTees([]);
    setSelectedTee('');
    setShowManualEntry(false);
    setManualCourseName('');
  }

  async function takeScorecardPhoto() {
    if (!ImagePicker) return;
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission needed', 'Allow camera access to scan a scorecard.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ base64: true, quality: 0.8 });
    if (result.canceled || !result.assets?.[0]?.base64) return;
    setPhotoLoading(true);
    try {
      const holes = await parseScorecardImage(result.assets[0].base64);
      setManualPars(holes.map(h => ({ number: h.number, par: h.par ?? 4, yardage: h.yardage ?? 0 })));
      setShowManualEntry(true);
    } catch {
      Alert.alert('Could not read scorecard', 'Try again with a clearer photo, or enter hole pars manually.');
    } finally {
      setPhotoLoading(false);
    }
  }

  function handleNameBlur(idx) {
    const name = names[idx].trim();
    if (!name || savedPlayers.includes(name)) return;
    setSavePrompt({ name, idx });
  }

  async function confirmSave() {
    await savePlayer(savePrompt.name);
    setSavedPlayers(prev => [...prev, savePrompt.name]);
    setSavePrompt(null);
  }

  function selectSavedPlayer(name) {
    setNames(prev => { const n = [...prev]; n[pickerIdx] = name; return n; });
    setPickerIdx(null);
  }

  function addCustomBean() {
    const id = `custom_${Date.now()}`;
    setCustomBeans(prev => [...prev, { id, name: '', v: 1, fb: false, free: true, custom: true }]);
    setEnabledBeans(prev => new Set([...prev, id]));
  }

  function updateCustomBeanName(id, name) {
    setCustomBeans(prev => prev.map(b => b.id === id ? { ...b, name } : b));
  }

  function removeCustomBean(id) {
    setCustomBeans(prev => prev.filter(b => b.id !== id));
    setEnabledBeans(prev => { const next = new Set(prev); next.delete(id); return next; });
  }

  function toggleBean(id, isFree) {
    if (!isFree && !pro) { setPaywallVisible(true); return; }
    setEnabledBeans(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function saveBeanPrefs() {
    const standardIds = new Set(BEAN_DEFS.map(b => b.id));
    saveBeanPreferences([...enabledBeans].filter(id => standardIds.has(id)));
    setBeanPrefsSaved(true);
    Alert.alert('Saved', 'Your bean selection will be used by default next time.');
  }

  async function startRound() {
    if (!canPlay) { setTrialExpiredVisible(true); return; }
    const players = names.slice(0, playerCount).map(n => n.trim());
    if (players.some(n => !n)) {
      setSavePrompt({ error: 'Please enter a name for each player.' });
      return;
    }
    const val = parseFloat(beanValue);
    if (gameMode === 'beans' && (isNaN(val) || val <= 0)) {
      setSavePrompt({ error: 'Enter a positive dollar amount per bean.' });
      return;
    }
    const nassauVal = parseFloat(nassauStake);
    if (gameMode === 'nassau' && (isNaN(nassauVal) || nassauVal <= 0)) {
      setSavePrompt({ error: 'Enter a positive Nassau stake amount.' });
      return;
    }
    if (gameMode === 'nassau' && nassauFormat === 'teams' && players.length !== 4) {
      setSavePrompt({ error: '2v2 Teams requires exactly 4 players.' });
      return;
    }
    if (gameMode === 'nassau' && nassauFormat === 'teams') {
      const aCount = teamAssign.slice(0, players.length).filter(t => t === 0).length;
      const bCount = teamAssign.slice(0, players.length).filter(t => t === 1).length;
      if (aCount !== 2 || bCount !== 2) {
        setSavePrompt({ error: 'Assign exactly 2 players to each team.' });
        return;
      }
    }
    if (gameMode === 'beans' && beansFormat === 'scramble' && beansScrambleMode === 'teams' && players.length !== 4) {
      setSavePrompt({ error: '2v2 Teams requires exactly 4 players.' });
      return;
    }
    if (gameMode === 'beans' && beansFormat === 'scramble' && beansScrambleMode === 'teams') {
      const aCount = teamAssign.slice(0, players.length).filter(t => t === 0).length;
      const bCount = teamAssign.slice(0, players.length).filter(t => t === 1).length;
      if (aCount !== 2 || bCount !== 2) {
        setSavePrompt({ error: 'Assign exactly 2 players to each team.' });
        return;
      }
    }

    const holeOffset = holeCount === 9 && nineChoice === 'back' ? 9 : 0;

    let course = null;
    if (showManualEntry) {
      const name = manualCourseName.trim() || 'Custom Course';
      let savedId = 'manual_' + Date.now();
      try {
        const saved = await saveCustomCourse(name, manualPars);
        savedId = saved.id;
      } catch {}
      course = {
        id: savedId,
        name,
        tee: '',
        totalPar: manualPars.reduce((s, h) => s + h.par, 0),
        holes: manualPars,
        custom: true,
      };
      addRecentCourse({ id: savedId, name });
    } else if (loadedCourse) {
      course = loadedCourse;
      addRecentCourse({ id: course.id, name: course.name });
    }

    const validCustom = customBeans.filter(b => b.name.trim());
    await saveCustomDefs(validCustom);
    const isGroupScramble = gameMode === 'beans' && beansFormat === 'scramble' && beansScrambleMode === 'group';
    const allEnabled = [...enabledBeans].filter(id =>
      (!id.startsWith('custom_') || validCustom.some(b => b.id === id))
      // Custom beans are always manually awarded (never auto-derived from comparing
      // the shared score), so they're exempt from the group scramble restriction.
      && (!isGroupScramble || id.startsWith('custom_') || SCRAMBLE_GROUP_BEAN_IDS.includes(id))
    );
    dispatch({
      type: 'START_ROUND',
      payload: {
        gameMode, nassauStake: nassauVal,
        nassauTeams: (gameMode === 'nassau' && nassauFormat === 'teams')
          ? [
              players.map((_, i) => i).filter(i => teamAssign[i] === 0),
              players.map((_, i) => i).filter(i => teamAssign[i] === 1),
            ]
          : null,
        nassauTeamFormat: nassauFormat === 'teams' ? teamSubFormat : 'match-play',
        nassauScoring: nassauFormat === 'individual' ? nassauScoring : 'match',
        beansTeams: (gameMode === 'beans' && beansFormat === 'scramble')
          ? (beansScrambleMode === 'teams'
              ? [
                  players.map((_, i) => i).filter(i => teamAssign[i] === 0),
                  players.map((_, i) => i).filter(i => teamAssign[i] === 1),
                ]
              : [players.map((_, i) => i)])
          : null,
        players, beanValue: val, enabledBeans: allEnabled, customBeans: validCustom,
        wagers: [], course, holeCount, holeOffset,
        pressMode: pressEnabled ? pressMode : null,
        spots: spotsEnabled ? spots.slice(0, players.length) : players.map(() => 0),
        ldCarryoverEnabled, kpCarryoverEnabled,
      },
    });
  }

  const courseLabel = loadedCourse
    ? [formatCourseTitle(loadedCourse.name, '', loadedCourse.tee), `Par ${loadedCourse.totalPar}`].filter(Boolean).join(' · ')
    : selectedCourse
    ? `${selectedCourse.name} — selecting tee…`
    : null;

  return (
    <View style={styles.root}>
      <ProBanner pro={pro} onUpgrade={() => setPaywallVisible(true)} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.hero} onLayout={e => setHeroWidth(e.nativeEvent.layout.width)}>
          {heroWidth > 0 && (
            <Image
              source={require('../../assets/hero-setup.webp')}
              style={[styles.heroImage, { width: heroWidth, height: heroWidth / HERO_SETUP_RATIO }]}
              resizeMode="cover"
            />
          )}
        </View>

        {lastRound && (
          <TouchableOpacity style={styles.lastRoundCard} onPress={() => setViewingLastRound(true)} activeOpacity={0.85}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.lastRoundTitle}>View Last Round</Text>
              <Text style={styles.lastRoundSub} numberOfLines={1}>
                {formatCourseTitle(lastRound.course?.name, '', '') || `${lastRound.players?.length || 0} players`} · {lastRound.holeCount || 18} holes
              </Text>
            </View>
            <Text style={styles.lastRoundChevron}>›</Text>
          </TouchableOpacity>
        )}

        <Modal visible={viewingLastRound} animationType="slide" onRequestClose={() => setViewingLastRound(false)}>
          <LastRoundScreen lastRound={lastRound} onClose={() => setViewingLastRound(false)} />
        </Modal>

        <Modal visible={onboardingVisible} animationType="fade">
          <OnboardingScreen onDone={handleOnboardingDone} />
        </Modal>

        <Modal visible={qrWelcomeVisible} animationType="fade" onRequestClose={() => setQrWelcomeVisible(false)}>
          <QRWelcomeScreen referralCode={getReferral()} onContinueInBrowser={() => setQrWelcomeVisible(false)} />
        </Modal>

        <Modal visible={authVisible && !qrWelcomeVisible} animationType="slide" onRequestClose={() => { markGuest(); setAuthVisible(false); }}>
          <AuthScreen onSkip={(asGuest) => { if (asGuest) markGuest(); setAuthVisible(false); }} initialMode={authInitialMode} />
        </Modal>

        {/* Course */}
        <Text style={styles.label}>Course</Text>
        {courseLabel ? (
          <View style={styles.courseChip}>
            <Text style={styles.courseChipText} numberOfLines={1}>{courseLabel}</Text>
            <TouchableOpacity onPress={clearCourse} style={styles.courseChipClear} accessibilityRole="button" accessibilityLabel="Clear selected course">
              <Text style={styles.courseChipClearText}>✕</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.courseSearchRow}>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
                placeholder="Search by course name (e.g. Pine Ridge)…"
                placeholderTextColor={colors.textLight}
                value={courseQuery}
                onChangeText={setCourseQuery}
                onSubmitEditing={searchByName}
                returnKeyType="search"
              />
              <TouchableOpacity style={styles.searchBtn} onPress={searchByName}>
                {courseLoading
                  ? <ActivityIndicator color={colors.white} size="small" />
                  : <Text style={styles.searchBtnText}>Search</Text>}
              </TouchableOpacity>
            </View>
            {!!courseError && courseError !== 'no_results' && (
              <Text style={styles.courseError}>{courseError}</Text>
            )}
            {courseError === 'no_results' && (
              <View style={styles.noResultsCard}>
                <Text style={styles.noResultsTitle}>Course not found?</Text>
                <Text style={styles.noResultsSub}>Add it so you and others can use it next time.</Text>
                <View style={styles.noResultsRow}>
                  <TouchableOpacity style={styles.noResultsBtn} onPress={() => { setShowManualEntry(true); setCourseError(''); }}>
                    <Text style={styles.noResultsBtnText}>Enter manually</Text>
                  </TouchableOpacity>
                  {Platform.OS !== 'web' && (
                    <TouchableOpacity style={[styles.noResultsBtn, { backgroundColor: colors.green }]} onPress={() => { setCourseError(''); takeScorecardPhoto(); }}>
                      {photoLoading
                        ? <ActivityIndicator color={colors.white} size="small" />
                        : <Text style={[styles.noResultsBtnText, { color: colors.white }]}>📷 Scan scorecard</Text>}
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            {/* Recent courses */}
            {!courseResults.length && recentCourses.length > 0 && (
              <>
                <Text style={styles.recentLabel}>Recent</Text>
                {recentCourses.map(c => (
                  <View key={c.id} style={styles.recentRow}>
                    <TouchableOpacity style={styles.recentName} onPress={() => selectCourse(c)}>
                      <Text style={styles.courseResultName}>{c.name}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.recentRemove}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      onPress={async () => {
                        await removeRecentCourse(c.id);
                        setRecentCourses(prev => prev.filter(r => r.id !== c.id));
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${c.name} from recent courses`}
                    >
                      <Text style={styles.recentRemoveText}>✕</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </>
            )}

            {/* Search results */}
            {courseResults.map(c => (
              <TouchableOpacity key={c.id} style={styles.courseResult} onPress={() => selectCourse(c)}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={styles.courseResultName}>{c.name}</Text>
                  {c.custom && <Text style={styles.customBadge}>custom</Text>}
                </View>
                {(c.city || c.state) && (
                  <Text style={styles.courseResultSub}>{[c.city, c.state].filter(Boolean).join(', ')}</Text>
                )}
              </TouchableOpacity>
            ))}

            {/* Always-visible add course option */}
            <View style={styles.addCourseRow}>
              <TouchableOpacity onPress={() => { setShowManualEntry(true); setCourseError(''); }} style={styles.addCourseLink}>
                <Text style={styles.addCourseLinkText}>Don't see your course? Add it manually</Text>
              </TouchableOpacity>
              {Platform.OS !== 'web' && (
                <TouchableOpacity onPress={() => { setCourseError(''); takeScorecardPhoto(); }} style={styles.addCourseLink}>
                  {photoLoading
                    ? <ActivityIndicator color={colors.green} size="small" />
                    : <Text style={styles.addCourseLinkText}>📷 Scan scorecard</Text>}
                </TouchableOpacity>
              )}
            </View>
          </>
        )}

        {/* Tee selector */}
        {selectedCourse && !showManualEntry && availableTees.length > 0 && (
          <>
            <Text style={styles.label}>Tees</Text>
            <View style={styles.teeRow}>
              {availableTees.map(tee => (
                <TouchableOpacity
                  key={tee}
                  style={[styles.teeBtn, selectedTee === tee && { backgroundColor: TEE_COLORS[tee] ?? colors.green, borderColor: TEE_COLORS[tee] ?? colors.green }]}
                  onPress={() => setSelectedTee(tee)}
                >
                  <Text style={[styles.teeBtnText, selectedTee === tee && styles.teeBtnTextActive]} numberOfLines={1}>{tee}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}

        {/* Manual course entry */}
        {showManualEntry && (
          <>
            <Text style={styles.label}>Course name</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Riverside Municipal"
              placeholderTextColor={colors.textLight}
              value={manualCourseName}
              onChangeText={setManualCourseName}
              maxLength={60}
            />
            {Platform.OS !== 'web' && (
              <View style={styles.manualScanRow}>
                <TouchableOpacity style={styles.scanBtn} onPress={takeScorecardPhoto} disabled={photoLoading}>
                  {photoLoading
                    ? <ActivityIndicator color={colors.green} size="small" />
                    : <Text style={styles.scanBtnText}>📷 Scan scorecard instead</Text>}
                </TouchableOpacity>
              </View>
            )}
            <Text style={styles.label}>Hole pars &amp; yardage</Text>
            <View style={styles.manualGrid}>
              {manualPars.map((h, i) => (
                <View key={i} style={styles.manualCell}>
                  <Text style={styles.manualHoleNum}>{i + 1}</Text>
                  <View style={styles.manualParRow}>
                    <TouchableOpacity onPress={() => setManualPars(prev => prev.map((x, j) => j === i ? { ...x, par: Math.max(3, x.par - 1) } : x))}>
                      <Text style={styles.manualAdj}>−</Text>
                    </TouchableOpacity>
                    <Text style={styles.manualPar}>{h.par}</Text>
                    <TouchableOpacity onPress={() => setManualPars(prev => prev.map((x, j) => j === i ? { ...x, par: Math.min(6, x.par + 1) } : x))}>
                      <Text style={styles.manualAdj}>+</Text>
                    </TouchableOpacity>
                  </View>
                  <TextInput
                    style={styles.manualYardage}
                    keyboardType="number-pad"
                    placeholder="yds"
                    placeholderTextColor={colors.textLight}
                    value={h.yardage > 0 ? String(h.yardage) : ''}
                    onChangeText={v => setManualPars(prev => prev.map((x, j) => j === i ? { ...x, yardage: parseInt(v) || 0 } : x))}
                    maxLength={4}
                  />
                </View>
              ))}
            </View>
            <TouchableOpacity style={styles.altBtn} onPress={() => { setShowManualEntry(false); setManualCourseName(''); }}>
              <Text style={styles.altBtnText}>Cancel</Text>
            </TouchableOpacity>
          </>
        )}

        {/* Round length */}
        <Text style={styles.label}>Round length</Text>
        <View style={styles.row}>
          {[9, 18].map(n => (
            <TouchableOpacity
              key={n}
              style={[styles.countBtn, holeCount === n && styles.countBtnActive]}
              onPress={() => setHoleCount(n)}
            >
              <Text style={[styles.countBtnText, holeCount === n && styles.countBtnTextActive]}>
                {n} holes
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        {holeCount === 9 && (
          <>
            <Text style={styles.label}>Which 9?</Text>
            <View style={styles.row}>
              {['front', 'back'].map(choice => (
                <TouchableOpacity
                  key={choice}
                  style={[styles.countBtn, nineChoice === choice && styles.countBtnActive]}
                  onPress={() => setNineChoice(choice)}
                >
                  <Text style={[styles.countBtnText, nineChoice === choice && styles.countBtnTextActive]}>
                    {choice === 'front' ? 'Front 9 (1–9)' : 'Back 9 (10–18)'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}

        {/* Player count */}
        <Text style={styles.label}>Players</Text>
        <View style={styles.row}>
          {[2,3,4,5].map(n => {
            const locked = n > maxPlayers;
            return (
              <TouchableOpacity
                key={n}
                style={[styles.countBtn, playerCount === n && styles.countBtnActive, locked && styles.countBtnLocked]}
                onPress={() => locked ? setPaywallVisible(true) : setPlayerCount(n)}
              >
                <Text style={[styles.countBtnText, playerCount === n && styles.countBtnTextActive, locked && styles.countBtnTextLocked]}>
                  {n}{locked ? ' 🔒' : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Player name inputs */}
        <Text style={styles.label}>Player names</Text>
        {Array.from({ length: playerCount }, (_, i) => (
          <View key={i} style={styles.playerInputRow}>
            <TextInput
              style={[styles.input, { flex: 1, marginBottom: 0 }]}
              placeholder={`Player ${i + 1}`}
              placeholderTextColor={colors.textLight}
              value={names[i]}
              onChangeText={v => setNames(prev => { const n = [...prev]; n[i] = v; return n; })}
              onBlur={() => handleNameBlur(i)}
              maxLength={20}
            />
            <TouchableOpacity style={styles.pickerBtn} onPress={() => setPickerIdx(i)}>
              <Text style={styles.pickerBtnText}>▾</Text>
            </TouchableOpacity>
          </View>
        ))}

        {/* Game mode selector */}
        <Text style={styles.label}>Game</Text>
        <View style={styles.gameModeRow}>
          {[
            { id: 'beans',  label: '🫘 Beans' },
            { id: 'nassau', label: '⛳ Nassau' },
          ].map(({ id, label }) => (
            <View key={id} style={styles.gameModeBtnWrap}>
              <TouchableOpacity
                style={[styles.gameModeBtn, gameMode === id && styles.gameModeBtnActive]}
                onPress={() => setGameMode(id)}
                activeOpacity={0.8}
              >
                <Text style={[styles.gameModeBtnText, gameMode === id && styles.gameModeBtnTextActive]}>
                  {label}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.gameModeInfoBadge}
                onPress={() => setInfoModal(INFO_CONTENT[id])}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                activeOpacity={0.7}
              >
                <Text style={styles.gameModeInfoBadgeText}>?</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>

        {gameMode === 'nassau' && (
          <>
            <Text style={styles.label}>Format</Text>
            <View style={styles.gameModeRow}>
              {[
                { id: 'individual', label: '👤 Individual' },
                { id: 'teams',      label: '👥 2v2 Teams' },
              ].map(({ id, label }) => (
                <TouchableOpacity
                  key={id}
                  style={[styles.gameModeBtn, nassauFormat === id && styles.gameModeBtnActive]}
                  onPress={() => setNassauFormat(id)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.gameModeBtnText, nassauFormat === id && styles.gameModeBtnTextActive]}>
                    {label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {nassauFormat === 'individual' && (
              <>
                <Text style={styles.label}>Scoring</Text>
                {[
                  { id: 'match',  label: 'Match Play',  desc: 'Win the most holes head-to-head. Presses available between any pair once they\'re 2 down.' },
                  { id: 'stroke', label: 'Stroke Play', desc: 'Lowest total strokes wins each leg (front / back / total). No presses.' },
                ].map(({ id, label, desc }) => (
                  <TouchableOpacity
                    key={id}
                    style={[styles.formatOptionRow, nassauScoring === id && styles.formatOptionRowActive]}
                    onPress={() => setNassauScoring(id)}
                    activeOpacity={0.8}
                  >
                    <View style={[styles.formatRadio, nassauScoring === id && styles.formatRadioActive]}>
                      {nassauScoring === id && <View style={styles.formatRadioDot} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.formatOptionLabel, nassauScoring === id && { color: colors.green }]}>{label}</Text>
                      <Text style={styles.formatOptionDesc}>{desc}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </>
            )}

            {nassauFormat === 'teams' && playerCount === 4 && (
              <TeamAssignmentPicker names={names} teamAssign={teamAssign} setTeamAssign={setTeamAssign} />
            )}
            {nassauFormat === 'teams' && playerCount !== 4 && (
              <Text style={styles.fieldHint}>⚠️ Set player count to 4 to use 2v2 Teams.</Text>
            )}

            {nassauFormat === 'teams' && (
              <>
                <Text style={styles.label}>Team Format</Text>
                {[
                  { id: 'match-play', label: 'Best Ball', desc: 'Each player plays their own ball, best score of hole recorded' },
                  { id: 'scramble',   label: 'Scramble',   desc: 'One shared ball — scored hole-by-hole, just like match play' },
                ].map(({ id, label, desc }) => (
                  <TouchableOpacity
                    key={id}
                    style={[styles.formatOptionRow, teamSubFormat === id && styles.formatOptionRowActive]}
                    onPress={() => setTeamSubFormat(id)}
                    activeOpacity={0.8}
                  >
                    <View style={[styles.formatRadio, teamSubFormat === id && styles.formatRadioActive]}>
                      {teamSubFormat === id && <View style={styles.formatRadioDot} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.formatOptionLabel, teamSubFormat === id && { color: colors.green }]}>{label}</Text>
                      <Text style={styles.formatOptionDesc}>{desc}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </>
            )}

            <Text style={styles.label}>$ per leg (front / back / total)</Text>
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              value={nassauStake}
              onChangeText={setNassauStake}
              placeholder="5.00"
              placeholderTextColor={colors.textLight}
            />
            <Text style={styles.fieldHint}>
              {nassauFormat === 'teams'
                ? `A $5 Nassau = $5/leg — winning team collects $5 total ($2.50 each).`
                : `A $5 Nassau = $5 front nine + $5 back nine + $5 total — max $15 at stake.`}
            </Text>
          </>
        )}

        {gameMode === 'beans' && <>
        {/* Beans format: individual (default) or scramble */}
        <Text style={styles.label}>Format</Text>
        <View style={styles.gameModeRow}>
          {[
            { id: 'individual', label: '👤 Individual' },
            { id: 'scramble',   label: '🎯 Scramble' },
          ].map(({ id, label }) => (
            <TouchableOpacity
              key={id}
              style={[styles.gameModeBtn, beansFormat === id && styles.gameModeBtnActive]}
              onPress={() => setBeansFormat(id)}
              activeOpacity={0.8}
            >
              <Text style={[styles.gameModeBtnText, beansFormat === id && styles.gameModeBtnTextActive]}>
                {label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {beansFormat === 'scramble' && (
          <>
            <Text style={styles.label}>Scoring</Text>
            {[
              { id: 'group', label: 'Group',      desc: `All ${playerCount} players share one score. Long Drive, KP, and a few other beans are still tracked per player.` },
              { id: 'teams', label: '2v2 Teams',  desc: 'Two teams of 2, each sharing one score. Long Drive, KP, and a few other beans are still earned individually.' },
            ].map(({ id, label, desc }) => (
              <TouchableOpacity
                key={id}
                style={[styles.formatOptionRow, beansScrambleMode === id && styles.formatOptionRowActive]}
                onPress={() => setBeansScrambleMode(id)}
                activeOpacity={0.8}
              >
                <View style={[styles.formatRadio, beansScrambleMode === id && styles.formatRadioActive]}>
                  {beansScrambleMode === id && <View style={styles.formatRadioDot} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.formatOptionLabel, beansScrambleMode === id && { color: colors.green }]}>{label}</Text>
                  <Text style={styles.formatOptionDesc}>{desc}</Text>
                </View>
              </TouchableOpacity>
            ))}
            {beansScrambleMode === 'teams' && playerCount === 4 && (
              <TeamAssignmentPicker names={names} teamAssign={teamAssign} setTeamAssign={setTeamAssign} />
            )}
            {beansScrambleMode === 'teams' && playerCount !== 4 && (
              <Text style={styles.fieldHint}>⚠️ Set player count to 4 to use 2v2 Teams.</Text>
            )}
          </>
        )}

        {/* Press — only meaningful for individual (non-scramble, non-team)
            beans rounds; the final settle-up math only accounts for it in
            that case. */}
        {beansFormat === 'individual' && (
          <View style={styles.beanRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.beanName}>Enable Press</Text>
              <Text style={styles.beanDesc}>Raise the bean value partway through the round</Text>
            </View>
            <Switch value={pressEnabled} onValueChange={setPressEnabled} trackColor={{ true: colors.green }} />
          </View>
        )}
        {beansFormat === 'individual' && pressEnabled && (
          <>
            {[
              { id: 'anytime', label: 'Anytime',  desc: 'Any player can press at any point — the new value applies from that hole forward.' },
              { id: 'tenth',   label: '10th Hole', desc: 'Bean value doubles (or your chosen amount) starting on the back nine.' },
              { id: 'perHole', label: 'Per Hole',  desc: 'A side bet between specific players on one hole only, at its own value.' },
            ].map(({ id, label, desc }) => (
              <TouchableOpacity
                key={id}
                style={[styles.formatOptionRow, pressMode === id && styles.formatOptionRowActive]}
                onPress={() => setPressMode(id)}
                activeOpacity={0.8}
              >
                <View style={[styles.formatRadio, pressMode === id && styles.formatRadioActive]}>
                  {pressMode === id && <View style={styles.formatRadioDot} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.formatOptionLabel, pressMode === id && { color: colors.green }]}>{label}</Text>
                  <Text style={styles.formatOptionDesc}>{desc}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </>
        )}

        {/* Bean value */}
        <Text style={styles.label}>$ per bean</Text>
        <TextInput
          style={styles.input}
          keyboardType="decimal-pad"
          value={beanValue}
          onChangeText={setBeanValue}
          placeholder="1.00"
          placeholderTextColor={colors.textLight}
        />

        {/* Handicap beans */}
        <Text style={styles.label}>Handicap</Text>
        <View style={[styles.beanRow, { borderLeftColor: colors.green }]}>
          <View style={[styles.beanDot, { backgroundColor: colors.green }]} />
          <View style={{ flex: 1 }}>
            <Text style={styles.beanName}>Enable Handicap Beans</Text>
            <Text style={styles.beanDesc}>Give players a bean head-start to balance handicaps</Text>
          </View>
          <Switch value={spotsEnabled} onValueChange={setSpotsEnabled} trackColor={{ true: colors.green }} />
        </View>
        {spotsEnabled && (
          <View style={styles.spotsWrap}>
            {names.slice(0, playerCount).map((name, i) => (
              <View key={i} style={styles.spotRow}>
                <Text style={styles.spotName} numberOfLines={1}>{name || `Player ${i + 1}`}</Text>
                <View style={styles.spotControls}>
                  <TouchableOpacity style={styles.spotBtn} onPress={() => setSpots(prev => { const n = [...prev]; n[i] = Math.max(0, n[i] - 1); return n; })} activeOpacity={0.75}>
                    <Text style={styles.spotBtnText}>−</Text>
                  </TouchableOpacity>
                  <Text style={styles.spotVal}>{spots[i] ?? 0}</Text>
                  <TouchableOpacity style={styles.spotBtn} onPress={() => setSpots(prev => { const n = [...prev]; n[i] = (n[i] ?? 0) + 1; return n; })} activeOpacity={0.75}>
                    <Text style={styles.spotBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
            <Text style={styles.spotHint}>Spotted beans are added to each player's total at settlement</Text>
          </View>
        )}

        {/* Bean list — group scramble hides beans that are a guaranteed wash
            when every player shares one score (Skins, Birdie, Eagle, etc.) */}
        <Text style={styles.label}>Beans</Text>
        {beansFormat === 'scramble' && beansScrambleMode === 'group' && (
          <Text style={styles.fieldHint}>Group Scramble: only beans independent of the shared score are offered.</Text>
        )}
        {beanPrefsSaved && !beanListExpanded ? (
          <View style={styles.beanPrefsCollapsed}>
            <Text style={styles.beanPrefsSummary} numberOfLines={2}>
              {BEAN_DEFS.filter(b => !b.impromptu && enabledBeans.has(b.id)).map(b => b.name).join(', ') || 'No beans selected'}
            </Text>
            <TouchableOpacity onPress={() => setBeanListExpanded(true)} activeOpacity={0.7}>
              <Text style={styles.beanPrefsAdjustLink}>Adjust</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {BEAN_DEFS.filter(b => !b.impromptu)
              .filter(b => !(beansFormat === 'scramble' && beansScrambleMode === 'group') || SCRAMBLE_GROUP_BEAN_IDS.includes(b.id))
              .map(bean => {
              const locked = !bean.free && !pro;
              const on = enabledBeans.has(bean.id);
              return (
                <React.Fragment key={bean.id}>
                  <View style={[styles.beanRow, { borderLeftColor: locked ? colors.gold : colors.green }]}>
                    <View style={[styles.beanDot, { backgroundColor: locked ? colors.gold : colors.green }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.beanName}>
                        {bean.name}
                        {locked && <Text style={styles.beanProBadge}> PRO</Text>}
                        <Text style={[styles.beanValue, bean.v < 0 && styles.neg]}>
                          {'  '}{beanLabel(bean.v, bean.awardToOthers)}
                        </Text>
                      </Text>
                      {bean.desc ? <Text style={styles.beanDesc}>{bean.desc}</Text> : null}
                    </View>
                    <Switch
                      value={on}
                      onValueChange={() => toggleBean(bean.id, bean.free)}
                      trackColor={{ true: colors.green }}
                    />
                  </View>
                  {bean.id === 'longDrive' && on && (
                    <View style={styles.carryoverRow}>
                      <Text style={styles.carryoverIcon}>↩</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.carryoverLabel}>Carry over Long Drive</Text>
                        <Text style={styles.carryoverDesc}>No winner = bean rolls to next hole</Text>
                      </View>
                      <Switch
                        value={ldCarryoverEnabled}
                        onValueChange={setLdCarryoverEnabled}
                        trackColor={{ true: colors.green }}
                      />
                    </View>
                  )}
                  {bean.id === 'kp' && on && (
                    <View style={styles.carryoverRow}>
                      <Text style={styles.carryoverIcon}>↩</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.carryoverLabel}>Carry over KP</Text>
                        <Text style={styles.carryoverDesc}>No winner = bean rolls to next hole</Text>
                      </View>
                      <Switch
                        value={kpCarryoverEnabled}
                        onValueChange={setKpCarryoverEnabled}
                        trackColor={{ true: colors.green }}
                      />
                    </View>
                  )}
                </React.Fragment>
              );
            })}

            <TouchableOpacity style={styles.saveBeanPrefsBtn} onPress={saveBeanPrefs} activeOpacity={0.7}>
              <Text style={styles.saveBeanPrefsText}>💾 Save bean preferences</Text>
            </TouchableOpacity>
            <Text style={styles.fieldHint}>Saves this selection as your default — collapsed to a summary on future visits, with an Adjust link to reopen it.</Text>
          </>
        )}

        {customBeans.map(bean => (
          <View key={bean.id} style={[styles.beanRow, { borderLeftColor: colors.green }]}>
            <View style={[styles.beanDot, { backgroundColor: colors.green }]} />
            <View style={{ flex: 1 }}>
              <TextInput
                style={styles.customBeanInput}
                value={bean.name}
                onChangeText={t => updateCustomBeanName(bean.id, t)}
                placeholder="Custom bean name…"
                placeholderTextColor={colors.textLight}
                maxLength={32}
              />
              <Text style={styles.beanDesc}>earns 1 bean</Text>
            </View>
            <TouchableOpacity onPress={() => removeCustomBean(bean.id)} style={{ paddingHorizontal: 8 }} accessibilityRole="button" accessibilityLabel={bean.name ? `Remove ${bean.name}` : 'Remove custom bean'}>
              <Text style={{ fontSize: 18, color: colors.textLight }}>✕</Text>
            </TouchableOpacity>
          </View>
        ))}

        <TouchableOpacity style={styles.addCustomBtn} onPress={addCustomBean} activeOpacity={0.7}>
          <Text style={styles.addCustomText}>+ Add custom bean</Text>
        </TouchableOpacity>
        </>}

        {!pro && (
          <View style={styles.trialBadgeWrap}>
            <Text style={styles.trialBadge}>
              {roundsLeft > 0 ? `${roundsLeft} free round${roundsLeft === 1 ? '' : 's'} remaining` : 'Free trial complete — upgrade to keep playing'}
            </Text>
          </View>
        )}

        <TouchableOpacity style={styles.startBtn} onPress={startRound} activeOpacity={0.88}>
          <Text style={styles.startText}>Start Round</Text>
          <Text style={styles.startArrow}>→</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Saved player picker */}
      <Modal visible={pickerIdx !== null} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.pickerSheet}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>Select player</Text>
              <TouchableOpacity onPress={() => setPickerIdx(null)}>
                <Text style={styles.pickerClose}>Done</Text>
              </TouchableOpacity>
            </View>
            <FlatList
              data={savedPlayers}
              keyExtractor={item => item}
              renderItem={({ item }) => (
                <View style={styles.pickerItem}>
                  <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0 }} onPress={() => selectSavedPlayer(item)}>
                    <View style={styles.pickerAvatar}>
                      <Text style={styles.pickerAvatarText}>{item.slice(0,2).toUpperCase()}</Text>
                    </View>
                    <Text style={styles.pickerItemText}>{item}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={async () => {
                    await deleteSavedPlayer(item);
                    setSavedPlayers(prev => prev.filter(n => n !== item));
                  }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel={`Remove ${item} from saved players`}>
                    <Text style={{ fontSize: 18, color: '#999', paddingHorizontal: 12 }}>✕</Text>
                  </TouchableOpacity>
                </View>
              )}
              ListEmptyComponent={
                <Text style={styles.pickerEmpty}>No saved players yet.{'\n'}Type a name and tap away to save it.</Text>
              }
            />
          </View>
        </View>
      </Modal>

      {/* Save player prompt */}
      <Modal visible={!!savePrompt && !savePrompt.error} transparent animationType="fade">
        <View style={styles.promptOverlay}>
          <View style={styles.promptCard}>
            <Text style={styles.promptTitle}>Save player?</Text>
            <Text style={styles.promptSub}>
              Save <Text style={{ fontWeight: '700' }}>{savePrompt?.name}</Text> to your player list for future rounds?
            </Text>
            <TouchableOpacity style={styles.promptSave} onPress={confirmSave}>
              <Text style={styles.promptSaveText}>Save</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.promptSkip} onPress={() => setSavePrompt(null)}>
              <Text style={styles.promptSkipText}>Not now</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Error prompt */}
      <Modal visible={!!savePrompt?.error} transparent animationType="fade">
        <View style={styles.promptOverlay}>
          <View style={styles.promptCard}>
            <Text style={styles.promptTitle}>Oops</Text>
            <Text style={styles.promptSub}>{savePrompt?.error}</Text>
            <TouchableOpacity style={styles.promptSave} onPress={() => setSavePrompt(null)}>
              <Text style={styles.promptSaveText}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <PaywallModal visible={paywallVisible} onClose={() => setPaywallVisible(false)} onUnlock={() => setPro(true)} />

      {/* Trial expired modal */}
      <Modal visible={trialExpiredVisible} transparent animationType="fade">
        <View style={styles.promptOverlay}>
          <View style={styles.promptCard}>
            <View style={styles.trialExpiredLogoWrap}>
              <Image source={require('../../assets/icon.png')} style={styles.trialExpiredLogo} resizeMode="cover" />
            </View>
            <Text style={styles.promptTitle}>Free trial complete</Text>
            <Text style={styles.promptSub}>
              You've played your 3 free rounds. Upgrade to TeeWager Pro to keep playing unlimited rounds and unlock all features.
            </Text>
            <TouchableOpacity
              style={styles.promptSave}
              onPress={() => {
                setTrialExpiredVisible(false);
                // App Store guideline 3.1.1 — never link out to purchase a
                // subscription from inside the iOS/Android app; only the web
                // build may send users to Stripe. Native always uses IAP.
                if (Platform.OS === 'web') Linking.openURL('https://www.teewager.io/upgrade');
                else setPaywallVisible(true);
              }}
              activeOpacity={0.85}
            >
              <Text style={styles.promptSaveText}>{Platform.OS === 'web' ? 'Upgrade at teewager.io →' : 'Upgrade to Pro →'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.promptSkip} onPress={() => setTrialExpiredVisible(false)}>
              <Text style={styles.promptSkipText}>Maybe later</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Info popup for the "?" badge on each Game mode button. */}
      <Modal visible={!!infoModal} transparent animationType="fade" onRequestClose={() => setInfoModal(null)}>
        <TouchableOpacity style={styles.infoOverlay} activeOpacity={1} onPress={() => setInfoModal(null)}>
          <TouchableWithoutFeedback>
            <View style={[styles.infoCard, { maxHeight: '85%' }]}>
              {infoModal && (
                <>
                  <Text style={styles.infoTitle}>{infoModal.title}</Text>
                  <ScrollView style={styles.infoScroll} showsVerticalScrollIndicator={false}>
                    <Text style={styles.infoDesc}>{infoModal.desc}</Text>
                    <Text style={styles.infoFormatsHeading}>Formats</Text>
                    {infoModal.formats.map((f, fi) => (
                      <View key={fi} style={styles.infoSubItem}>
                        <Text style={styles.infoSubLabel}>{f.label}</Text>
                        <Text style={styles.infoSubDesc}>{f.desc}</Text>
                      </View>
                    ))}
                  </ScrollView>
                  <TouchableOpacity style={styles.infoCloseBtn} onPress={() => setInfoModal(null)}>
                    <Text style={styles.infoCloseBtnText}>Got it</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          </TouchableWithoutFeedback>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: 100 },

  gameModeRow:          { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
  gameModeBtn:          { flex: 1, paddingVertical: 13, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', backgroundColor: colors.white },
  gameModeBtnActive:    { borderColor: colors.green, backgroundColor: colors.green },
  gameModeBtnText:      { fontSize: 15, fontWeight: '700', color: colors.textMid },
  gameModeBtnTextActive:{ color: colors.white },
  fieldHint:            { fontSize: 12, color: colors.textLight, marginBottom: spacing.sm },
  teamGrid:             { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
  teamColumn:           { flex: 1, borderRadius: radius.md, padding: spacing.sm, borderWidth: 1 },
  teamColumnA:          { borderColor: colors.green, backgroundColor: 'rgba(34,139,34,0.08)' },
  teamColumnB:          { borderColor: colors.teamBlue, backgroundColor: 'rgba(29,111,164,0.08)' },
  teamColumnHeader:     { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 },
  teamColumnPlayer:     { fontSize: 13, fontWeight: '600', color: colors.textDark, paddingVertical: 1 },
  teamAssignRow:        { flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, borderWidth: 1.5, padding: spacing.sm, marginBottom: spacing.xs },
  teamAssignRowA:       { borderColor: colors.green, backgroundColor: 'rgba(34,139,34,0.06)' },
  teamAssignRowB:       { borderColor: colors.teamBlue, backgroundColor: 'rgba(29,111,164,0.06)' },
  teamAssignBadge:      { fontSize: 13, fontWeight: '700' },
  teamToggle:           { flexDirection: 'row', gap: 6 },
  teamToggleBtn:        { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.offWhite },
  teamToggleBtnA:       { borderColor: colors.green, backgroundColor: colors.green },
  teamToggleBtnB:       { borderColor: colors.teamBlue, backgroundColor: colors.teamBlue },
  teamToggleBtnText:    { fontSize: 12, fontWeight: '700', color: colors.textMid },
  teamToggleBtnTextActive: { color: colors.white },

  // Hero header
  hero:      { borderRadius: radius.xl, marginBottom: spacing.lg, overflow: 'hidden', ...shadow.green },
  heroImage: { width: '100%' },

  // Last round history card
  lastRoundCard:    { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginBottom: spacing.lg, ...shadow.sm },
  lastRoundTitle:   { fontSize: 15, fontWeight: '700', color: colors.textDark },
  lastRoundSub:     { fontSize: 12, color: colors.textLight, marginTop: 2 },
  lastRoundChevron: { fontSize: 22, color: colors.textLight, fontWeight: '300' },

  label:   { fontSize: 12, fontWeight: '800', color: colors.textMid, marginTop: spacing.lg, marginBottom: spacing.sm, textTransform: 'uppercase', letterSpacing: 1 },

  gameModeBtnWrap:      { flex: 1, position: 'relative' },
  gameModeInfoBadge:    { position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.textLight, alignItems: 'center', justifyContent: 'center', zIndex: 10 },
  gameModeInfoBadgeText:{ fontSize: 11, fontWeight: '800', color: colors.textLight, lineHeight: 13 },

  infoOverlay:   { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  infoCard:      { backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.lg, width: '100%', maxWidth: 360, ...shadow.md },
  infoTitle:     { fontSize: 16, fontWeight: '900', color: colors.textDark, marginBottom: spacing.sm },
  infoScroll:    { maxHeight: 420 },
  infoDesc:      { fontSize: 13, color: colors.textMid, lineHeight: 18, marginBottom: spacing.md },
  infoFormatsHeading: { fontSize: 11, fontWeight: '800', color: colors.textMid, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: spacing.sm },
  infoSubItem:   { marginBottom: spacing.sm },
  infoSubLabel:  { fontSize: 13, fontWeight: '700', color: colors.textDark },
  infoSubDesc:   { fontSize: 12, color: colors.textMid, lineHeight: 16, marginTop: 1 },
  infoCloseBtn:  { marginTop: spacing.xs, alignSelf: 'flex-end', paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  infoCloseBtnText: { fontSize: 14, fontWeight: '800', color: colors.green },
  row:     { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },

  // Course search
  courseSearchRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.xs },
  searchBtn:       { backgroundColor: colors.green, borderRadius: radius.sm, paddingHorizontal: spacing.md, justifyContent: 'center', alignItems: 'center', minWidth: 80, minHeight: 50 },
  searchBtnText:   { color: colors.white, fontWeight: '800', fontSize: 15 },
  courseAltRow:    { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.xs },
  altBtn:          { flex: 1, paddingVertical: 13, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', backgroundColor: colors.white },
  altBtnText:      { fontSize: 14, color: colors.textMid, fontWeight: '600' },
  courseError:     { fontSize: 13, color: colors.red, marginTop: spacing.xs, marginBottom: spacing.xs },
  carryoverRow:    { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 10, paddingHorizontal: spacing.md, marginBottom: 6, marginLeft: 16, backgroundColor: '#eef6ee', borderRadius: 10, borderLeftWidth: 3, borderLeftColor: colors.green },
  carryoverIcon:   { fontSize: 16, color: colors.green, fontWeight: '700', width: 20, textAlign: 'center' },
  carryoverLabel:  { fontSize: 14, fontWeight: '700', color: colors.textDark },
  carryoverDesc:   { fontSize: 12, color: colors.textMid, marginTop: 1 },
  recentLabel:     { fontSize: 11, color: colors.textLight, fontWeight: '700', marginTop: spacing.sm, marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 },
  recentRow:       { flexDirection: 'row', alignItems: 'center' },
  recentName:      { flex: 1 },
  recentRemove:    { paddingHorizontal: 10, paddingVertical: 8 },
  recentRemoveText:{ fontSize: 14, color: colors.textLight },
  courseResult:    { backgroundColor: colors.white, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.xs, ...shadow.sm },
  courseResultName:{ fontSize: 15, fontWeight: '700', color: colors.textDark },
  courseResultSub: { fontSize: 12, color: colors.textLight, marginTop: 3 },
  courseChip:      { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.green, borderRadius: radius.pill, paddingVertical: 12, paddingHorizontal: spacing.md, marginBottom: spacing.xs, ...shadow.green },
  courseChipText:  { flex: 1, minWidth: 0, color: colors.white, fontWeight: '700', fontSize: 14 },
  courseChipClear: { paddingLeft: spacing.sm },
  courseChipClearText: { color: 'rgba(255,255,255,0.8)', fontSize: 18, fontWeight: '700' },

  // Tee selector
  teeRow:           { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  teeBtn:           { paddingVertical: 13, paddingHorizontal: 16, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white, minWidth: 54, maxWidth: 160 },
  teeBtnText:       { fontWeight: '700', color: colors.textDark, fontSize: 14 },
  teeBtnTextActive: { color: colors.white },

  // No results / add course
  noResultsCard:    { backgroundColor: colors.white, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm, borderWidth: 1.5, borderColor: colors.border, ...shadow.sm },
  noResultsTitle:   { fontSize: 15, fontWeight: '800', color: colors.textDark, marginBottom: 4 },
  noResultsSub:     { fontSize: 13, color: colors.textMid, marginBottom: spacing.sm },
  noResultsRow:     { flexDirection: 'row', gap: spacing.sm },
  noResultsBtn:     { flex: 1, paddingVertical: 12, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', backgroundColor: colors.white },
  noResultsBtnText: { fontSize: 14, fontWeight: '700', color: colors.textDark },
  customBadge:      { fontSize: 10, fontWeight: '800', color: colors.green, backgroundColor: 'rgba(26,74,46,0.1)', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 2, textTransform: 'uppercase', letterSpacing: 0.5 },
  addCourseRow:     { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xs, marginBottom: spacing.sm },
  addCourseLink:    { paddingVertical: 8 },
  addCourseLinkText:{ fontSize: 13, color: colors.green, fontWeight: '600' },

  // Manual entry
  manualScanRow:  { marginBottom: spacing.sm },
  scanBtn:        { paddingVertical: 10, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.green, borderStyle: 'dashed', alignItems: 'center' },
  scanBtnText:    { fontSize: 14, fontWeight: '600', color: colors.green },
  manualGrid:     { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.sm },
  manualCell:     { width: '18%', backgroundColor: colors.white, borderRadius: radius.sm, padding: spacing.xs, alignItems: 'center', ...shadow.sm },
  manualHoleNum:  { fontSize: 11, color: colors.textLight, fontWeight: '700', marginBottom: 2 },
  manualParRow:   { flexDirection: 'row', alignItems: 'center', gap: 4 },
  manualPar:      { fontSize: 16, fontWeight: '800', color: colors.textDark, minWidth: 18, textAlign: 'center' },
  manualAdj:      { fontSize: 20, color: colors.green, fontWeight: '700', paddingHorizontal: 2 },
  manualYardage:  { fontSize: 10, color: colors.textMid, borderBottomWidth: 1, borderBottomColor: colors.border, textAlign: 'center', width: '100%', marginTop: 3, paddingVertical: 2 },

  countBtn:           { flex: 1, paddingVertical: 15, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', backgroundColor: colors.white, ...shadow.sm },
  countBtnActive:     { backgroundColor: colors.green, borderColor: colors.green, ...shadow.green },
  countBtnLocked:     { borderColor: colors.gold, backgroundColor: colors.goldPale },
  countBtnText:       { fontWeight: '800', color: colors.textDark, fontSize: 14 },
  countBtnTextActive: { color: colors.white },
  countBtnTextLocked: { color: colors.gold },

  playerInputRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  input:          { backgroundColor: colors.white, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.border, padding: spacing.md, fontSize: 16, color: colors.textDark, marginBottom: spacing.sm },
  pickerBtn:      { backgroundColor: colors.green, borderRadius: radius.sm, paddingHorizontal: 16, paddingVertical: 16, justifyContent: 'center', alignItems: 'center' },
  pickerBtnText:  { color: colors.white, fontSize: 18, fontWeight: '700' },

  // Bean rows
  beanRow:      { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white, borderRadius: radius.md, borderLeftWidth: 3, borderLeftColor: colors.green, padding: spacing.md, marginBottom: spacing.sm, gap: spacing.sm, ...shadow.sm },
  beanDot:      { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },
  beanName:     { fontSize: 15, fontWeight: '700', color: colors.textDark },
  beanProBadge: { fontSize: 10, fontWeight: '800', color: colors.gold, letterSpacing: 0.5 },
  beanValue:    { fontSize: 13, fontWeight: '600', color: colors.green },
  neg:          { color: colors.red },
  beanDesc:     { fontSize: 12, color: colors.textLight, marginTop: 2 },
  customBeanInput: { fontSize: 15, fontWeight: '700', color: colors.textDark, padding: 0, marginBottom: 2 },
  addCustomBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', padding: spacing.md, marginBottom: spacing.sm, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.green, borderStyle: 'dashed', backgroundColor: colors.greenPale },
  addCustomText: { fontSize: 14, fontWeight: '700', color: colors.green },

  beanPrefsCollapsed: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginBottom: spacing.sm, ...shadow.sm },
  beanPrefsSummary:   { flex: 1, fontSize: 13, color: colors.textMid, marginRight: spacing.sm },
  beanPrefsAdjustLink:{ fontSize: 14, fontWeight: '700', color: colors.green },
  saveBeanPrefsBtn:   { alignItems: 'center', padding: spacing.sm, marginTop: 4, marginBottom: 4 },
  saveBeanPrefsText:  { fontSize: 14, fontWeight: '700', color: colors.green },

  // Spots
  spotsWrap:    { backgroundColor: colors.white, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.green, padding: spacing.sm, marginBottom: spacing.sm, ...shadow.sm },
  spotRow:      { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  spotName:     { flex: 1, fontSize: 15, fontWeight: '600', color: colors.textDark },
  spotControls: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  spotBtn:      { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.background, borderWidth: 1.5, borderColor: colors.green, justifyContent: 'center', alignItems: 'center' },
  spotBtnText:  { fontSize: 22, fontWeight: '700', color: colors.green, lineHeight: 24 },
  spotVal:      { width: 36, textAlign: 'center', fontSize: 20, fontWeight: '800', color: colors.textDark },
  spotHint:     { fontSize: 12, color: colors.textLight, marginTop: spacing.sm, textAlign: 'center', lineHeight: 18 },

  // Team sub-format picker
  formatOptionRow:       { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.sm, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.white, marginBottom: spacing.xs },
  formatOptionRowActive: { borderColor: colors.green, backgroundColor: 'rgba(26,74,46,0.05)' },
  formatRadio:           { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.border, justifyContent: 'center', alignItems: 'center', marginTop: 2, flexShrink: 0 },
  formatRadioActive:     { borderColor: colors.green },
  formatRadioDot:        { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.green },
  formatOptionLabel:     { fontSize: 14, fontWeight: '700', color: colors.textDark },
  formatOptionDesc:      { fontSize: 12, color: colors.textLight, marginTop: 2, lineHeight: 17 },

  // Press options

  trialBadgeWrap:    { alignSelf: 'center', backgroundColor: colors.goldPale, borderRadius: radius.pill, paddingVertical: 7, paddingHorizontal: spacing.md, marginTop: spacing.lg, borderWidth: 1, borderColor: 'rgba(184,134,11,0.25)' },
  trialBadge:        { textAlign: 'center', fontSize: 12.5, fontWeight: '700', color: '#8B6914', letterSpacing: 0.2 },
  trialExpiredLogoWrap: { width: 60, height: 60, borderRadius: 14, overflow: 'hidden', alignSelf: 'center', marginBottom: spacing.sm },
  trialExpiredLogo:  { width: 60, height: 60 },
  startBtn:  { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.green, borderRadius: radius.pill, paddingVertical: 21, alignItems: 'center', marginTop: spacing.lg, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.12)', ...shadow.green },
  startText: { color: colors.white, fontWeight: '900', fontSize: 19, letterSpacing: 0.5, textTransform: 'uppercase' },
  startArrow: { color: colors.goldLight, fontWeight: '900', fontSize: 20 },

  modalOverlay:     { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  pickerSheet:      { backgroundColor: colors.white, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, maxHeight: '65%', paddingBottom: 34 },
  pickerHeader:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.md, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  pickerTitle:      { fontSize: 17, fontWeight: '800', color: colors.textDark },
  pickerClose:      { fontSize: 16, color: colors.green, fontWeight: '700' },
  pickerItem:       { flexDirection: 'row', alignItems: 'center', padding: spacing.md, gap: spacing.md, borderBottomWidth: 0.5, borderBottomColor: colors.border },
  pickerAvatar:     { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.green, justifyContent: 'center', alignItems: 'center' },
  pickerAvatarText: { color: colors.white, fontWeight: '800', fontSize: 15 },
  pickerItemText:   { fontSize: 16, color: colors.textDark, fontWeight: '600' },
  pickerEmpty:      { padding: spacing.lg, textAlign: 'center', color: colors.textLight, fontSize: 15, lineHeight: 24 },

  promptOverlay:  { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  promptCard:     { backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.lg, width: '100%', maxWidth: 340, ...shadow.md },
  promptTitle:    { fontSize: 20, fontWeight: '900', color: colors.textDark, marginBottom: spacing.xs },
  promptSub:      { fontSize: 15, color: colors.textMid, marginBottom: spacing.lg, lineHeight: 23 },
  promptSave:     { backgroundColor: colors.green, borderRadius: radius.pill, paddingVertical: 15, alignItems: 'center', marginBottom: spacing.sm, ...shadow.green },
  promptSaveText: { color: colors.white, fontWeight: '800', fontSize: 16 },
  promptSkip:     { paddingVertical: 12, alignItems: 'center' },
  promptSkipText: { color: colors.textMid, fontSize: 15 },
});
