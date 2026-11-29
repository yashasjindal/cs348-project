import { useEffect, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { getCurrentUser, logout } from '../api.js';

export default function AccountLayout() {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    getCurrentUser()
      .then(({ user }) => {
        if (active) setUser(user);
      })
      .catch(() => {
        if (active) setUser(null);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleLogout() {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    setError('');

    try {
      await logout();
      navigate('/login', { replace: true });
    } catch {
      setError('Could not log out. Please try again.');
      setIsLoggingOut(false);
    }
  }

  return (
    <>
      {user && (
        <div className="account-actions">
          <p role="status">{error}</p>
          <button type="button" onClick={handleLogout} disabled={isLoggingOut}>
            {isLoggingOut ? 'Logging out…' : 'Log out'}
          </button>
        </div>
      )}
      <Outlet />
    </>
  );
}
