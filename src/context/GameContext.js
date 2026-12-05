import React, { createContext, useContext, useEffect, useReducer, useRef, useState } from 'react';
import { BEAN_DEFS, computeActiveBeans, makeGetHolePar } from '../utils/beans';
import { saveGame, loadGame, clearGame, loadCustomDefs, getRoundsPlayed, incrementRoundsPlayed, isPro as loadLocalPro, isTrialUsed, setTrialUsed, saveLastRound, loadLastRound, clearLastRound } from '../utils/storage';
import { fetchProfile, ensureProfile, isTrialExpired, trialRoundsLeft, TRIAL_ROUNDS } from '../utils/pro';
import { syncPurchasesIdentity } from '../utils/purchases';
import { supabase } from '../utils/supabase';
import { getReferral, clearReferral } from '../utils/referral';

const GameContext = createContext(null);

function makeEmptyScores(playerCount) {
  return Array.from({ length: playerCount }, () =>
    Array.from({ length: 18 }, () => ({}))
  );
}

function makeEmptyStrokes(playerCount) {
  return Array.from({ length: playerCount }, () =>
    Array.from({ length: 18 }, () => 0)
  );
}

// firstBonus tracks round-wide first occurrence per bean type:
// { birdie: { playerIdx, holeIdx }, threePutt: { playerIdx, holeIdx }, ... }
function makeFirstBonus() { return {}; }

const INITIAL_SETUP = {
  phase: 'setup', // 'setup' | 'round'
  gameMode: 'beans', // 'beans' | 'nassau'
  nassauStake: 5.00, // dollar amount per Nassau leg (front/back/total)
  nassauTeams: null, // null = individual; [[0,1],[2,3]] = 2v2 teams
  nassauTeamFormat: 'match-play', // 'match-play' | 'scramble' (legacy rounds may still hold 'best-ball'/'combined')
  nassauScoring: 'match', // individual Nassau only: 'match' (hole-by-hole, presses) | 'stroke' (total strokes per leg, no presses)
  beansTeams: null, // null = individual; [[0,1,2,3]] = group scramble; [[0,1],[2,3]] = 2v2 team scramble
  players: [],
  beanValue: 1.00,
  enabledBeans: BEAN_DEFS.filter(b => b.free).map(b => b.id),
  customBeans: [],
  scores: [],
  firstBonus: {},
  wagers: [],
  currentHole: 0,
  progressHole: 0,
  strokes: [],
  nassauPresses: { front: [], back: [], total: [] },
  ldCarryover: 0,
  ldCarryoverLastHole: -1,
  kpCarryover: 0,
  kpCarryoverLastHole: -1,
  skinsCarryover: 0,
  skinsCarryoverLastHole: -1,
  ldCarryoverEnabled: true,
  kpCarryoverEnabled: true,
  bonusBeanDescs: {}, // { [holeIdx]: string }
  pressMode: null,       // null | 'anytime' | 'tenth' | 'perHole'
  presses: [],           // [{holeIdx, value}] — for 'anytime'
  tenthPressed: false,
  tenthPressValue: null, // chosen dollar value for tenth-hole press
  holePresses: {},       // { [holeIdx]: {playerIdxs, value} } — for 'perHole'
  spots: [],             // [number] — bean spots (handicap) per player
  holeCount: 18,   // 9 or 18
  holeOffset: 0,   // 0 = front nine, 9 = back nine (only relevant for 9-hole rounds)
  course: null, // { id, name, tee, totalPar, holes: [{number,par,yardage,handicap}] }
};

function reducer(state, action) {
  switch (action.type) {
    case 'LOAD':
      return action.payload;

    case 'START_ROUND': {
      const { players, beanValue, enabledBeans, customBeans, wagers, course, holeCount = 18, holeOffset = 0, pressMode = null, spots = [], ldCarryoverEnabled = true, kpCarryoverEnabled = true, gameMode = 'beans', nassauStake = 5.00, nassauTeams = null, nassauTeamFormat = 'match-play', nassauScoring = 'match', beansTeams = null } = action.payload;
      return {
        ...state,
        phase: 'round',
        gameMode,
        nassauStake,
        nassauTeams,
        nassauTeamFormat,
        nassauScoring,
        beansTeams,
        players,
        beanValue,
        enabledBeans,
        customBeans: customBeans || [],
        wagers: wagers || [],
        course: course || null,
        holeCount,
        holeOffset,
        scores: makeEmptyScores(players.length),
        strokes: makeEmptyStrokes(players.length),
        nassauPresses: { front: [], back: [], total: [] },
        firstBonus: makeFirstBonus(),
        currentHole: 0,
        progressHole: 0,
        ldCarryover: 0,
        ldCarryoverLastHole: -1,
        kpCarryover: 0,
        kpCarryoverLastHole: -1,
        skinsCarryover: 0,
        skinsCarryoverLastHole: -1,
        ldCarryoverEnabled,
        kpCarryoverEnabled,
        bonusBeanDescs: {},
        pressMode: pressMode || null,
        presses: [],
        tenthPressed: false,
        tenthPressValue: null,
        holePresses: {},
        spots: spots || [],
      };
    }

    case 'SET_HOLE':
      return { ...state, currentHole: action.hole, progressHole: Math.max(state.progressHole, action.hole) };

    case 'SET_STROKE': {
      const { playerIdx, holeIdx, value } = action;
      const strokes = state.strokes.map((p, pi) =>
        pi !== playerIdx ? p : p.map((v, hi) => hi !== holeIdx ? v : Math.max(0, value))
      );
      return { ...state, strokes };
    }

    // Sets the same stroke value for every player in a 2v2 team (scramble — one shared ball).
    case 'SET_TEAM_STROKE': {
      const { playerIdxs, holeIdx, value } = action;
      const strokes = state.strokes.map((p, pi) =>
        !playerIdxs.includes(pi) ? p : p.map((v, hi) => hi !== holeIdx ? v : Math.max(0, value))
      );
      return { ...state, strokes };
    }

    case 'AWARD_BEAN': {
      const { playerIdx, holeIdx, beanId, delta, bean, skipFirstBonus = false } = action;
      const scores = state.scores.map((p, pi) =>
        pi !== playerIdx ? p : p.map((h, hi) => {
          if (hi !== holeIdx) return h;
          const cur = h[beanId] || 0;
          const next = Math.max(0, cur + delta);
          return { ...h, [beanId]: next };
        })
      );

      // track first-bonus: round-wide first occurrence per bean type. Skipped for
      // team/group-shared beans (e.g. a scramble birdie) — with one shot shared by
      // everyone, there's no single player to fairly hand the 2x bonus to.
      let firstBonus = state.firstBonus;
      if (bean?.fb && delta > 0 && !skipFirstBonus) {
        const cur = state.scores[playerIdx][holeIdx][beanId] || 0;
        if (cur === 0 && firstBonus[beanId] === undefined) {
          // First time this bean type has been awarded all round
          firstBonus = { ...firstBonus, [beanId]: { playerIdx, holeIdx } };
        }
      }
      if (bean?.fb && delta < 0) {
        const cur = state.scores[playerIdx][holeIdx][beanId] || 0;
        const first = firstBonus[beanId];
        if (cur === 1 && first?.playerIdx === playerIdx && first?.holeIdx === holeIdx) {
          // Undoing the round's first occurrence — restore the bonus slot
          const { [beanId]: _removed, ...rest } = firstBonus;
          firstBonus = rest;
        }
      }

      return { ...state, scores, firstBonus };
    }

    case 'SET_FIRST_BIRDIE_BONUS': {
      const { playerIdx, holeIdx } = action;
      return {
        ...state,
        firstBonus: { ...state.firstBonus, birdie: { playerIdx, holeIdx } },
      };
    }

    case 'LD_CARRYOVER':
      if (action.holeIdx <= (state.ldCarryoverLastHole ?? -1)) return state;
      return { ...state, ldCarryover: state.ldCarryover + 1, ldCarryoverLastHole: action.holeIdx };

    case 'LD_AWARD_WITH_CARRYOVER': {
      const { playerIdx, holeIdx, totalBeans: awardBeans } = action;
      let scores = state.scores.map((p) =>
        p.map((h, hi) => hi !== holeIdx ? h : { ...h, longDrive: 0 })
      );
      if (playerIdx >= 0) {
        scores = scores.map((p, pi) =>
          pi !== playerIdx ? p : p.map((h, hi) =>
            hi !== holeIdx ? h : { ...h, longDrive: awardBeans }
          )
        );
      }
      return { ...state, scores, ldCarryover: 0 };
    }

    case 'LD_RESTORE_CARRYOVER':
      return { ...state, ldCarryover: action.value };

    case 'KP_CARRYOVER':
      if (action.holeIdx <= (state.kpCarryoverLastHole ?? -1)) return state;
      return { ...state, kpCarryover: state.kpCarryover + 1, kpCarryoverLastHole: action.holeIdx };

    case 'KP_AWARD_WITH_CARRYOVER': {
      const { playerIdx, holeIdx, totalBeans: awardBeans } = action;
      let scores = state.scores.map((p) =>
        p.map((h, hi) => hi !== holeIdx ? h : { ...h, kp: 0 })
      );
      if (playerIdx >= 0) {
        scores = scores.map((p, pi) =>
          pi !== playerIdx ? p : p.map((h, hi) =>
            hi !== holeIdx ? h : { ...h, kp: awardBeans }
          )
        );
      }
      return { ...state, scores, kpCarryover: 0 };
    }

    case 'KP_RESTORE_CARRYOVER':
      return { ...state, kpCarryover: action.value };

    case 'SKINS_CARRYOVER':
      if (action.holeIdx <= (state.skinsCarryoverLastHole ?? -1)) return state;
      return { ...state, skinsCarryover: state.skinsCarryover + 1, skinsCarryoverLastHole: action.holeIdx };

    case 'SKINS_AWARD': {
      const { playerIdx, holeIdx, totalBeans: awardBeans } = action;
      let scores = state.scores.map(p =>
        p.map((h, hi) => hi !== holeIdx ? h : { ...h, lowBall: 0 })
      );
      if (playerIdx >= 0) {
        scores = scores.map((p, pi) =>
          pi !== playerIdx ? p : p.map((h, hi) =>
            hi !== holeIdx ? h : { ...h, lowBall: awardBeans }
          )
        );
      }
      return { ...state, scores, skinsCarryover: 0 };
    }

    case 'SKINS_RESTORE_CARRYOVER':
      return { ...state, skinsCarryover: action.value };

    case 'SET_WAGER_WINNER': {
      const wagers = state.wagers.map((w, i) =>
        i === action.wagerIdx ? { ...w, winnerId: action.winnerId } : w
      );
      return { ...state, wagers };
    }

    case 'ADD_PRESS':
      return { ...state, presses: [...state.presses, { holeIdx: action.holeIdx, value: action.value }] };

    case 'PRESS_TENTH':
      return { ...state, tenthPressed: true, tenthPressValue: action.value };

    case 'ADD_HOLE_PRESS':
      return { ...state, holePresses: { ...state.holePresses, [action.holeIdx]: { playerIdxs: action.playerIdxs, value: action.value } } };

    case 'REMOVE_HOLE_PRESS': {
      const { [action.holeIdx]: _removed, ...restPresses } = state.holePresses;
      return { ...state, holePresses: restPresses };
    }

    case 'SET_BONUS_DESC': {
      const { holeIdx, desc } = action;
      return { ...state, bonusBeanDescs: { ...state.bonusBeanDescs, [holeIdx]: desc } };
    }

    case 'NASSAU_PRESS': {
      const { leg, startHole, players: pressPlayers } = action;
      const legPresses = [...(state.nassauPresses[leg] || []), { startHole, ...(pressPlayers ? { players: pressPlayers } : {}) }];
      return { ...state, nassauPresses: { ...state.nassauPresses, [leg]: legPresses } };
    }

    case 'RESET':
      return { ...INITIAL_SETUP, customBeans: state.customBeans };

    default:
      return state;
  }
}

export function GameProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, INITIAL_SETUP);
  const [pro, setPro] = useState(false);
  const [profile, setProfile] = useState({ is_pro: false, rounds_completed: 0 });
  const [loading, setLoading] = useState(true);
  // Trial enforcement for guests (no Supabase session) can't use `profile`
  // (that's DB-backed, keyed by user id) — it's tracked locally instead, the
  // same AsyncStorage round counter and pro flag a native guest purchase
  // already writes to (see PaywallModal's storePro), just not previously read back.
  const [hasSession, setHasSession] = useState(false);
  const [guestRoundsPlayed, setGuestRoundsPlayed] = useState(0);

  async function refreshGuestRounds() {
    setGuestRoundsPlayed(await getRoundsPlayed());
  }

  // Guest free-trial-round nudge: shown once, after a guest's very first
  // completed round, offering one bonus round with Pro unlocked. Lives here
  // rather than in ProBanner because ProBanner remounts fresh at every
  // phase transition (App.js swaps between RoundNavigator and SetupScreen),
  // so any state it owned locally would be lost before this could ever fire.
  const [postRoundVisible, setPostRoundVisible] = useState(false);
  const [postRoundView, setPostRoundView] = useState('nudge'); // 'nudge' | 'paywall'
  // True for exactly the one bonus round accepted below — deliberately not
  // persisted anywhere, since it's meant to expire the moment that round
  // ends (see the effect below), not survive a restart.
  const [trialActive, setTrialActive] = useState(false);

  const prevPhaseRef = useRef(state.phase);
  useEffect(() => {
    const prevPhase = prevPhaseRef.current;
    prevPhaseRef.current = state.phase;
    if (!(prevPhase === 'round' && state.phase !== 'round')) return;

    if (trialActive) {
      setTrialActive(false);
      setPro(false);
      setPostRoundView('paywall');
      setPostRoundVisible(true);
      return;
    }

    if (!hasSession && !pro && guestRoundsPlayed === 1) {
      isTrialUsed().then(used => {
        if (!used) {
          setPostRoundView('nudge');
          setPostRoundVisible(true);
        }
      });
    }
  }, [state.phase]);

  async function acceptTrial() {
    await setTrialUsed();
    setTrialActive(true);
    setPro(true);
    setPostRoundVisible(false);
  }

  // Last-round history: a single, read-only snapshot of whatever round just
  // finished, viewable (Breakdown/Settle Up) until the next round actually
  // starts. Needs the full outgoing state, not just the phase flag — by the
  // time a phase-change effect sees RESET's result, the round data it reset
  // is already gone, so a ref tracks the previous full state instead.
  const [lastRound, setLastRound] = useState(null);
  const prevStateRef = useRef(state);
  useEffect(() => {
    const prevState = prevStateRef.current;
    prevStateRef.current = state;
    // Skip while the initial mount is still resolving — resuming a saved
    // in-progress round dispatches LOAD with phase 'round', which would
    // otherwise look like "a new round just started" and wipe the
    // previously saved last-round history for no reason.
    if (loading) return;
    if (prevState.phase === 'round' && state.phase !== 'round') {
      setLastRound(prevState);
      saveLastRound(prevState).catch(e => console.warn('Save last round failed', e));
    } else if (prevState.phase !== 'round' && state.phase === 'round') {
      setLastRound(null);
      clearLastRound().catch(e => console.warn('Clear last round failed', e));
    }
  }, [state, loading]);

  function skipPostRound() {
    setPostRoundVisible(false);
  }

  function handleTrialPurchaseSuccess() {
    setPro(true);
    setPostRoundVisible(false);
  }

  async function refreshProfile(userId) {
    if (!userId) return;
    let ref = getReferral();
    // No web ?ref= found — this account may have come from a partner QR's
    // "download the app" path instead, where the referral code was captured
    // against this email via capture-qr-lead before the user ever left the
    // browser (see QRWelcomeScreen). Claim it now that there's a real session.
    if (!ref) {
      try {
        const { data } = await supabase.functions.invoke('resolve-referral');
        if (data?.referral_code) ref = data.referral_code;
      } catch (e) {
        console.warn('resolve-referral failed', e);
      }
    }
    await ensureProfile(userId, ref);
    const p = await fetchProfile(userId);
    setProfile(p);
    setPro(!!p.is_pro);
    // Consumed (or determined not to apply, e.g. an existing account) —
    // don't let a stale partner code from a prior QR scan linger and
    // attach itself to some unrelated later sign-up on this device.
    if (ref) clearReferral();
  }

  useEffect(() => {
    (async () => {
      const [saved, customs, savedLastRound] = await Promise.all([loadGame(), loadCustomDefs(), loadLastRound()]);
      // Discard saves from before gameMode was added — they would default to beans even for Nassau rounds
      if (saved && saved.gameMode !== undefined) dispatch({ type: 'LOAD', payload: { ...saved, customBeans: customs } });
      else if (saved) dispatch({ type: 'LOAD', payload: { ...INITIAL_SETUP, customBeans: customs } });
      else if (customs.length) dispatch({ type: 'LOAD', payload: { ...INITIAL_SETUP, customBeans: customs } });
      if (savedLastRound) setLastRound(savedLastRound);

      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        setHasSession(true);
        await Promise.all([refreshProfile(session.user.id), syncPurchasesIdentity(session.user.id)]);
      } else {
        setHasSession(false);
        const [grp, localPro] = await Promise.all([getRoundsPlayed(), loadLocalPro()]);
        setGuestRoundsPlayed(grp);
        if (localPro) setPro(true);
        syncPurchasesIdentity(null);
      }

      setLoading(false);
    })();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        setHasSession(true);
        refreshProfile(session.user.id);
        syncPurchasesIdentity(session.user.id);
      } else {
        setHasSession(false);
        setProfile({ is_pro: false, rounds_completed: 0 });
        refreshGuestRounds();
        loadLocalPro().then(setPro);
        syncPurchasesIdentity(null);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  // Auto-save whenever round state changes; clear on reset. Writes are queued
  // sequentially (never more than one in flight) so a slow write for an older
  // state can't complete after — and overwrite — a newer one already saved.
  const saveQueueRef = useRef({ inFlight: false, latestState: null, dirty: false });
  useEffect(() => {
    if (loading) return;
    if (state.phase !== 'round') {
      clearGame().catch(e => console.warn('Clear game failed', e));
      return;
    }
    const q = saveQueueRef.current;
    q.latestState = state;
    q.dirty = true;
    if (q.inFlight) return;
    const runSave = () => {
      q.inFlight = true;
      q.dirty = false;
      const toSave = q.latestState;
      saveGame(toSave)
        .catch(e => console.warn('Auto-save failed', e))
        .finally(() => {
          q.inFlight = false;
          if (q.dirty) runSave();
        });
    };
    runSave();
  }, [state, loading]);

  const activeBeans = computeActiveBeans(state);
  const getHolePar = makeGetHolePar(state);

  const canPlay = pro || (hasSession ? !isTrialExpired(profile) : guestRoundsPlayed < TRIAL_ROUNDS);
  const roundsLeft = hasSession ? trialRoundsLeft(profile) : Math.max(0, TRIAL_ROUNDS - guestRoundsPlayed);

  return (
    <GameContext.Provider value={{ state, dispatch, pro, setPro, profile, setProfile, refreshProfile, refreshGuestRounds, canPlay, roundsLeft, loading, activeBeans, getHolePar, hasSession, guestRoundsPlayed, postRoundVisible, postRoundView, acceptTrial, skipPostRound, handleTrialPurchaseSuccess, lastRound }}>
      {children}
    </GameContext.Provider>
  );
}

export function useGame() {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be inside GameProvider');
  return ctx;
}
