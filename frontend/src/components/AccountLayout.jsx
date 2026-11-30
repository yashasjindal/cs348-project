import { useEffect, useRef, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { changeBasketItem, getBasket, logout, notifyAccountChanged } from '../api.js';

export default function AccountLayout() {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [vid, setVid] = useState(null);
  const [items, setItems] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [basketError, setBasketError] = useState('');
  const [saving, setSaving] = useState(false);
  const saveInProgress = useRef(false);
  const accountVersion = useRef(0);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const version = accountVersion.current;
    setLoadError('');
    getBasket()
      .then(({ user: currentUser, items }) => {
        if (!active || version !== accountVersion.current) return;
        if (user?.uid !== currentUser.uid) setVid(null);
        setUser(currentUser);
        if (!saveInProgress.current || user?.uid !== currentUser.uid) setItems(items);
      })
      .catch((err) => {
        if (!active || version !== accountVersion.current) return;
        if (err.loginRequired) navigate('/login', { replace: true });
        else setLoadError(err.message);
      });
    return () => {
      active = false;
    };
  }, [navigate, refresh, user?.uid]);

  useEffect(() => {
    const channel = new BroadcastChannel('smartcart-account');
    function reload() {
      setRefresh((value) => value + 1);
    }
    function accountChanged() {
      accountVersion.current++;
      setItems(null);
      reload();
    }
    channel.addEventListener('message', accountChanged);
    window.addEventListener('focus', reload);
    window.addEventListener('pageshow', reload);
    return () => {
      channel.close();
      window.removeEventListener('focus', reload);
      window.removeEventListener('pageshow', reload);
    };
  }, []);

  async function changeItem(pid, change) {
    if (saveInProgress.current || isLoggingOut) return;
    saveInProgress.current = true;
    setSaving(true);
    setBasketError('');
    const version = accountVersion.current;
    try {
      const { items } = await changeBasketItem(pid, change, user.uid);
      if (version === accountVersion.current) setItems(items);
    } catch (err) {
      if (version !== accountVersion.current) return;
      if (err.loginRequired) navigate('/login', { replace: true });
      else {
        setBasketError(err.message);
        if (err.status === 409) {
          setItems(null);
          setRefresh((value) => value + 1);
        }
      }
    } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  }

  async function handleLogout() {
    if (isLoggingOut || saveInProgress.current) return;
    setIsLoggingOut(true);
    setError('');

    try {
      await logout();
      notifyAccountChanged();
      navigate('/login', { replace: true });
    } catch {
      setError('Could not log out. Please try again.');
      setIsLoggingOut(false);
    }
  }

  if (loadError) return <p role="alert">{loadError}</p>;
  if (items === null) return <p role="status">Loading your basket…</p>;

  return (
    <>
      <div className="account-actions">
        <p>{user.username}</p>
        {error && <p role="alert">{error}</p>}
        <button type="button" onClick={handleLogout} disabled={isLoggingOut || saving}>
          {isLoggingOut ? 'Logging out…' : 'Log out'}
        </button>
      </div>
      <Outlet key={user.uid} context={{ items, changeItem, saving, basketError, isLoggingOut, vid, setVid }} />
    </>
  );
}
