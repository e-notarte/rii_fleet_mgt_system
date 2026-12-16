import { supabase } from './fleet-supabase-client.js';

const TABLE_NAME = 'fleet_management_state';
const WORKSPACE_ID = 'shared';
const PENDING_KEY = 'fleet_cloud_sync_pending_v1';
const BASELINE_KEY = 'fleet_cloud_baseline_v1';
const APPROVED_DOMAINS = new Set([
  'riibuilders.com',
  'riibuilders.com.ph',
  'rmrriibuilders.com',
  'rmrriibuilders.com.ph',
]);
const FLEET_CACHE_KEYS = [
  'vehicle_dispatch_overrides',
  'rii_custom_company_vehicles',
  'rii_driver_trip_tickets',
  'rii_driver_trip_tickets_deleted',
  'fleet_trip_ticket_submission_status_v1',
  'rii_driver_monthly_lto',
  'rii_driver_kra2_incidents',
  'rii_driver_kra3_feedback',
  'rii_lto_or_renewals_cache_v1',
  'rii_lto_or_renewals_deleted_v1',
  'rii_vehicle_insurance_cache_v1',
  'rii_vehicle_insurance_deleted_v1',
  'fleet_monthly_kpi',
];

let cloudVersion = 0;
let writesBlocked = false;
let currentUser = null;
let saveTimer = null;
let saveInFlight = false;
let saveQueued = false;
let lastSavedFingerprint = '';

const statusElement = document.getElementById('fleetCloudStatus');
const exportButton = document.getElementById('fleetExportBackup');
const importButton = document.getElementById('fleetImportBackup');
const importFile = document.getElementById('fleetImportFile');
const accountNameElement = document.getElementById('fleetAccountName');
const accountMenuNameElement = document.getElementById('fleetAccountMenuName');
const accountMenuEmailElement = document.getElementById('fleetAccountMenuEmail');
const accountAvatarElement = document.getElementById('fleetAccountAvatar');

function setStatus(message) {
  if (statusElement) statusElement.textContent = message;
}

function isApprovedEmail(email) {
  const domain = String(email || '').toLowerCase().split('@').pop();
  return APPROVED_DOMAINS.has(domain);
}

function collectFleetState() {
  const state = {};
  FLEET_CACHE_KEYS.forEach((key) => {
    const serialized = localStorage.getItem(key);
    if (serialized !== null) state[key] = serialized;
  });
  return state;
}

function applyFleetState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error('The Fleet backup is invalid.');
  }
  let changed = false;
  FLEET_CACHE_KEYS.forEach((key) => {
    if (typeof state[key] === 'string') {
      if (localStorage.getItem(key) !== state[key]) {
        localStorage.setItem(key, state[key]);
        changed = true;
      }
    } else if (Object.prototype.hasOwnProperty.call(state, key)) {
      throw new Error(`The Fleet backup has an invalid value for ${key}.`);
    }
  });
  lastSavedFingerprint = JSON.stringify(collectFleetState());
  if (changed) {
    window.dispatchEvent(new Event('fleet-state-applied'));
  }
}

function readBaseline() {
  const serialized = localStorage.getItem(BASELINE_KEY);
  if (!serialized) return null;
  try {
    const baseline = JSON.parse(serialized);
    if (!Number.isInteger(baseline.version) || baseline.version < 1 || !baseline.state) return null;
    return baseline;
  } catch {
    return null;
  }
}

function saveBaseline(state, version) {
  localStorage.setItem(BASELINE_KEY, JSON.stringify({ version, state }));
}

async function fetchWorkspace() {
  const { data, error } = await supabase
    .from(TABLE_NAME)
    .select('id, state, version')
    .eq('id', WORKSPACE_ID)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function saveWorkspace({ force = false } = {}) {
  if (!currentUser || writesBlocked) return;
  if (saveInFlight) {
    saveQueued = true;
    return;
  }

  const state = collectFleetState();
  const fingerprint = JSON.stringify(state);
  if (!force && cloudVersion > 0 && fingerprint === lastSavedFingerprint) {
    localStorage.removeItem(PENDING_KEY);
    return;
  }

  saveInFlight = true;
  const updatedAt = new Date().toISOString();
  try {
    if (cloudVersion === 0) {
      const { data, error } = await supabase
        .from(TABLE_NAME)
        .insert({
          id: WORKSPACE_ID,
          state,
          version: 1,
          updated_at: updatedAt,
          updated_by: currentUser.id,
        })
        .select('version')
        .single();
      if (error) throw new Error(error.message);
      cloudVersion = Number(data.version);
    } else {
      const { data, error } = await supabase
        .from(TABLE_NAME)
        .update({
          state,
          version: cloudVersion + 1,
          updated_at: updatedAt,
          updated_by: currentUser.id,
        })
        .eq('id', WORKSPACE_ID)
        .eq('version', cloudVersion)
        .select('version')
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) throw new Error('The Fleet workspace changed in another session.');
      cloudVersion = Number(data.version);
    }

    lastSavedFingerprint = fingerprint;
    saveBaseline(state, cloudVersion);
    localStorage.removeItem(PENDING_KEY);
    setStatus('Fleet shared workspace is synchronized');
  } finally {
    saveInFlight = false;
    if (saveQueued) {
      saveQueued = false;
      scheduleWorkspaceSave(250);
    }
  }
}

function scheduleWorkspaceSave(delayMs = 600) {
  if (writesBlocked) return;
  localStorage.setItem(PENDING_KEY, 'true');
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveWorkspace().catch((error) => {
      setStatus(`Fleet sync failed: ${error.message}`);
    });
  }, delayMs);
}

async function initialize() {
  setStatus('Verifying Fleet access...');
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session || !data.session.user) {
    setStatus('Fleet authentication required');
    window.location.replace('./index.html');
    return;
  }

  const sessionUser = data.session.user;
  if (!isApprovedEmail(sessionUser.email)) {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) throw signOutError;
    setStatus('Fleet access denied');
    window.location.replace('./index.html');
    return;
  }

  // Verify user session and fetch profile in parallel instead of sequentially
  const [userResult, profileResult] = await Promise.all([
    supabase.auth.getUser(),
    supabase
      .from('profiles')
      .select('role, full_name, approval_status')
      .eq('id', sessionUser.id)
      .single(),
  ]);

  const { data: userData, error: userError } = userResult;
  if (userError || !userData.user) {
    setStatus('Unable to verify Fleet session');
    return;
  }
  if (!isApprovedEmail(userData.user.email)) {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) throw signOutError;
    setStatus('Fleet access denied');
    window.location.replace('./index.html');
    return;
  }

  const { data: profile, error: profileError } = profileResult;
  if (profileError || !profile) {
    setStatus('Your account profile is not ready. Contact an administrator.');
    window.location.replace('./index.html');
    return;
  }
  if (profile.approval_status !== 'approved' || String(profile.role || '').toLowerCase() !== 'admin') {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) throw signOutError;
    setStatus('An approved administrator account is required for Fleet.');
    window.location.replace('./index.html');
    return;
  }

  sessionStorage.setItem('isAuthenticated', 'true');
  sessionStorage.setItem('userRole', profile.role);
  const accountName = String(profile.full_name || userData.user.email || 'Fleet Admin').trim();
  const accountEmail = String(userData.user.email || 'Administrator').trim();
  sessionStorage.setItem('userFullName', accountName);
  sessionStorage.setItem('fleet-user-email', accountEmail);
  if (accountNameElement) accountNameElement.textContent = accountName;
  if (accountMenuNameElement) accountMenuNameElement.textContent = accountName;
  if (accountMenuEmailElement) accountMenuEmailElement.textContent = accountEmail;
  if (accountAvatarElement) {
    const initials = accountName.split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase();
    accountAvatarElement.textContent = initials || 'FA';
  }
  currentUser = userData.user;
  window.dispatchEvent(new Event('fleet-auth-ready'));
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      sessionStorage.removeItem('isAuthenticated');
      sessionStorage.removeItem('userRole');
      sessionStorage.removeItem('userFullName');
      sessionStorage.removeItem('fleet-user-email');
      window.location.replace('./index.html');
    }
  });

  try {
    const record = await fetchWorkspace();
    if (record) {
      cloudVersion = Number(record.version);
      const pending = localStorage.getItem(PENDING_KEY) === 'true';
      const baseline = readBaseline();
      if (pending && (!baseline || baseline.version !== cloudVersion)) {
        writesBlocked = true;
        setStatus('Sync conflict: export a backup before reloading');
      } else {
        if (!pending) {
          applyFleetState(record.state);
          saveBaseline(record.state, cloudVersion);
        }
        setStatus('Fleet shared workspace is synchronized');
      }
    } else {
      cloudVersion = 0;
      await saveWorkspace();
    }
  } catch (error) {
    setStatus(`Fleet cloud unavailable: ${error.message}`);
  }

  window.dispatchEvent(new Event('fleet-workspace-ready'));
  supabase.channel('fleet-management-shared')
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: TABLE_NAME,
      filter: `id=eq.${WORKSPACE_ID}`,
    }, (payload) => {
      if (payload.eventType === 'DELETE') {
        writesBlocked = true;
        setStatus('Shared Fleet workspace was deleted');
        return;
      }
      const remoteVersion = Number(payload.new?.version);
      if (!Number.isInteger(remoteVersion) || remoteVersion <= cloudVersion) return;
      if (localStorage.getItem(PENDING_KEY) === 'true') {
        writesBlocked = true;
        setStatus('Sync conflict: export a backup before reloading');
        return;
      }
      try {
        applyFleetState(payload.new.state);
        cloudVersion = remoteVersion;
        saveBaseline(payload.new.state, cloudVersion);
        setStatus('Fleet shared data updated from another session');
      } catch (error) {
        setStatus(`Unable to apply Fleet update: ${error.message}`);
      }
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') setStatus('Fleet Realtime connected');
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setStatus('Fleet Realtime unavailable; fallback sync remains active');
      }
    });
}

window.addEventListener('fleet-data-changed', () => {
  scheduleWorkspaceSave(600);
});

document.getElementById('fleetSignOut')?.addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    sessionStorage.removeItem('isAuthenticated');
    sessionStorage.removeItem('userRole');
    sessionStorage.removeItem('userFullName');
    sessionStorage.removeItem('fleet-user-email');
    window.location.replace('./index.html');
  } catch (error) {
    button.disabled = false;
    setStatus(`Unable to sign out: ${error.message}`);
  }
});

exportButton?.addEventListener('click', () => {
  const payload = {
    module: 'fleet-management',
    exported_at: new Date().toISOString(),
    state: collectFleetState(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `fleet-management-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
});

importButton?.addEventListener('click', () => importFile?.click());
importFile?.addEventListener('change', async () => {
  const file = importFile.files?.[0];
  if (!file) return;
  try {
    const payload = JSON.parse(await file.text());
    if (payload.module !== 'fleet-management' || !payload.state) {
      throw new Error('This backup is not a Fleet management backup.');
    }
    applyFleetState(payload.state);
    localStorage.setItem(PENDING_KEY, 'true');
    setStatus('Fleet backup imported; changes pending sync');
    await saveWorkspace({ force: true });
  } catch (error) {
    setStatus(`Fleet backup import failed: ${error.message}`);
  } finally {
    importFile.value = '';
  }
});

window.addEventListener('online', () => {
  if (localStorage.getItem(PENDING_KEY) === 'true' || saveTimer !== null || saveQueued) {
    saveWorkspace({ force: true }).catch((error) => setStatus(`Fleet retry failed: ${error.message}`));
  }
});
window.addEventListener('beforeunload', () => {
  if (!writesBlocked && (saveTimer !== null || saveInFlight || saveQueued)) {
    localStorage.setItem(PENDING_KEY, 'true');
  }
});

initialize().catch((error) => setStatus(`Fleet initialization failed: ${error.message}`));
