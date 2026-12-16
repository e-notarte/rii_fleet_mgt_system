import { supabase } from './fleet-supabase-client.js';

const APPROVED_DOMAINS = new Set([
  'riibuilders.com',
  'riibuilders.com.ph',
  'rmrriibuilders.com',
  'rmrriibuilders.com.ph',
]);
const EMAIL_KEY = 'fleet-remembered-email';
const CONSENT_KEY = 'fleet-cookie-consent';

const form = document.getElementById('loginForm');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const rememberMe = document.getElementById('rememberMe');
const signInButton = document.getElementById('signInButton');
const errorBox = document.getElementById('loginError');
const errorText = errorBox.querySelector('span');
const cookieBanner = document.getElementById('cookieBanner');
const cookieDialog = document.getElementById('cookieDialog');
const optionalStorage = document.getElementById('optionalStorage');
const passwordToggle = document.getElementById('togglePassword');
const consent = localStorage.getItem(CONSENT_KEY);

function isApprovedEmail(email) {
  const domain = String(email || '').trim().toLowerCase().split('@').pop();
  return APPROVED_DOMAINS.has(domain);
}

function showError(message) {
  errorText.textContent = message;
  errorBox.classList.add('visible');
}

function hideError() {
  errorText.textContent = '';
  errorBox.classList.remove('visible');
}

function setCookieConsent(value) {
  localStorage.setItem(CONSENT_KEY, value);
  if (value !== 'accepted') localStorage.removeItem(EMAIL_KEY);
  cookieBanner.hidden = true;
  cookieDialog.hidden = true;
}

if (consent) cookieBanner.hidden = true;
if (consent === 'accepted') {
  const rememberedEmail = localStorage.getItem(EMAIL_KEY);
  if (rememberedEmail) {
    emailInput.value = rememberedEmail;
    rememberMe.checked = true;
  }
}

document.getElementById('acceptOptional').addEventListener('click', () => setCookieConsent('accepted'));
document.getElementById('rejectOptional').addEventListener('click', () => setCookieConsent('rejected'));
document.getElementById('openCookieSettings').addEventListener('click', () => {
  optionalStorage.checked = localStorage.getItem(CONSENT_KEY) === 'accepted';
  cookieDialog.hidden = false;
});
document.getElementById('closeCookieSettings').addEventListener('click', () => {
  cookieDialog.hidden = true;
});
document.getElementById('saveCookieSettings').addEventListener('click', () => {
  setCookieConsent(optionalStorage.checked ? 'accepted' : 'rejected');
});

passwordToggle.addEventListener('click', () => {
  const showPassword = passwordInput.type === 'password';
  passwordInput.type = showPassword ? 'text' : 'password';
  passwordToggle.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
  passwordToggle.title = showPassword ? 'Hide password' : 'Show password';
  passwordToggle.querySelector('i').className = showPassword
    ? 'fa-regular fa-eye-slash'
    : 'fa-regular fa-eye';
});

document.getElementById('forgotPassword').addEventListener('click', (event) => {
  event.preventDefault();
  showError('Please contact your system administrator to reset your password.');
});

async function redirectExistingSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) return;

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw userError || new Error('Unable to verify your sign-in.');
  if (!isApprovedEmail(userData.user.email)) {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) throw signOutError;
    showError('Use an authorized R-II Builders email address.');
    return;
  }
  window.location.replace('./fleet-dashboard.html');
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideError();

  const email = emailInput.value.trim().toLowerCase();
  const password = passwordInput.value;
  if (!email || !password) {
    showError('Please enter your email address and password.');
    return;
  }
  if (!isApprovedEmail(email)) {
    showError('Use an authorized R-II Builders email address.');
    return;
  }

  signInButton.disabled = true;
  signInButton.textContent = 'Signing in...';
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      passwordInput.value = '';
      showError('Invalid email or password.');
      return;
    }

    if (!isApprovedEmail(data.user.email)) {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
      showError('Use an authorized R-II Builders email address.');
      return;
    }

    if (rememberMe.checked && localStorage.getItem(CONSENT_KEY) === 'accepted') {
      localStorage.setItem(EMAIL_KEY, data.user.email.toLowerCase());
    } else {
      localStorage.removeItem(EMAIL_KEY);
    }
    window.location.replace('./fleet-dashboard.html');
  } catch (error) {
    console.error('Fleet sign-in failed.', error);
    showError('Unable to reach the authentication service. Check your connection and try again.');
  } finally {
    signInButton.disabled = false;
    signInButton.textContent = 'Sign In';
  }
});

redirectExistingSession().catch((error) => {
  console.error('Unable to verify the Fleet session.', error);
  showError('Unable to verify your session. Refresh the page and try again.');
});
