import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getVendors } from '../api.js';
import Button from '../components/button/Button.jsx';
import '../components/filter/Filter.css';
import './SelectStore.css';
import './LoginPage.css';

export default function SelectStorePage({ onLogout }) {
  const navigate = useNavigate();

  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getVendors()
      .then((rows) => {
        setVendors(rows);
      })
      .catch((e) => {
        setError(e.message);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  function handleStoreChange(event) {
    const selectedVid = Number(event.target.value);

    if (!selectedVid) return;

    // Save the selected store so ShopPage can use it.
    localStorage.setItem('selectedVendor', JSON.stringify(selectedVid));

    navigate('/shop');
  }

  return (
    <main className="login-page select-store-page">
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
    
        <section className="store-content">
          <p className="store-content-eyebrow">YOUR GROCERY LIST</p>

          <h1>Choose a store</h1>

          <h2>Where are you shopping today?</h2>

                  <p className="store-instruction">
                      Select a store to open your shopping list.
                  </p>

                  <select
                      className="filter-select store-select"
                      value=""
                      onChange={handleStoreChange}
                      disabled={loading || vendors.length === 0}
                  >
                      <option value="">
                          {loading ? 'Loading stores...' : 'Select a store'}
                      </option>

                      {vendors.map((vendor) => (
                          <option key={vendor.vid} value={vendor.vid}>
                              {vendor.name}
                          </option>
                      ))}
                  </select>

                  {error && <p className="store-error">{error}</p>}

          {!loading && !error && vendors.length === 0 && (
            <p className="store-error">No stores are currently available.</p>
          )}
        </section>
      </div>

      <footer className="store-footer">
        <span>A LITTLE LESS SPENDING. A LITTLE MORE KNOWING.</span>
        <span>SMARTCART　 /　 MAKE EVERY BASKET COUNT</span>
      </footer>
    </main>
  );
}