import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { login, register, notifyAccountChanged } from '../api.js';
import Button from '../components/button/Button.jsx';
import './LoginPage.css';

export default function LoginPage() {
  const navigate = useNavigate();
  const [isSigningUp, setIsSigningUp] = useState(false);
  const [status, setStatus] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const actionLabel = isSigningUp ? 'Sign up' : 'Log in';
  const pendingLabel = isSigningUp ? 'Creating account…' : 'Logging in…';

  function switchMode() {
    setIsSigningUp(!isSigningUp);
    setStatus('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) return;

    const form = new FormData(event.currentTarget);
    setStatus('');
    setIsSubmitting(true);

    try {
      const authenticate = isSigningUp ? register : login;
      await authenticate(form.get('username'), form.get('password'));
      notifyAccountChanged();
      navigate('/select-store', { replace: true });;
    } catch (error) {
      setStatus(error.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <header className="login-brand">SmartCart</header>

      <div className="login-layout">
        <aside className="login-welcome" aria-label="About SmartCart">
          <p className="login-eyebrow">A LITTLE LESS SPENDING.</p>
          <p className="login-headline">Good groceries.<br />Smarter choices.</p>
          <p>Build your basket, compare store prices, and see where your money goes.</p>

          <div className="login-receipt">
            <h2>One smart grocery run</h2>
            <ol>
              <li>Pick your usual store</li>
              <li>Add your grocery essentials</li>
              <li>Compare your basket total</li>
            </ol>
            <p>Less guesswork. More in your basket.</p>
          </div>
        </aside>

        <form className="login-form" aria-labelledby="login-title" onSubmit={handleSubmit}>
          <h1 id="login-title">{isSigningUp ? 'Create an account' : 'Log in'}</h1>

          <label>
            Username
            <input name="username" type="text" autoComplete="username" placeholder="Enter your username" required />
          </label>
          <label>
            Password
            <input
              key={actionLabel}
              name="password"
              type="password"
              autoComplete={isSigningUp ? 'new-password' : 'current-password'}
              minLength={isSigningUp ? 8 : undefined}
              aria-describedby={isSigningUp ? 'signup-password-hint' : undefined}
              placeholder="••••••••"
              required
            />
            {isSigningUp && <small id="signup-password-hint">Use at least 8 characters.</small>}
          </label>

          <Button
            text={isSubmitting ? pendingLabel : actionLabel + ' →'}
            type="search"
            htmlType="submit"
            disabled={isSubmitting}
          />
          <div className="login-feedback">
            <p role="status" className="login-status">{status}</p>
            <p>
              {isSigningUp ? 'Already have an account?' : 'Need an account?'}{' '}
              <button
                className="login-switch"
                type="button"
                onClick={switchMode}
                disabled={isSubmitting}
              >
                {isSigningUp ? 'Log in' : 'Sign up'}
              </button>
            </p>
          </div>
        </form>
      </div>
    </main>
  );
}
