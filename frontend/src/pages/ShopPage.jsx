import React from 'react'
import './ShopPage.css'
import { useEffect, useState, useRef } from 'react';
import { getVendors, quoteBasket, searchProducts } from '../api.js';
import { useNavigate, useOutletContext } from 'react-router-dom';
import Button from '../components/button/Button.jsx'
import ProductCard from '../components/product_card/ProductCard.jsx'
import BasketCard from '../components/basket_card/BasketCard.jsx'
import SearchBar from '../components/search_bar/SearchBar.jsx';
import Filter from '../components/filter/Filter.jsx';

function ShopPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [results, setResults] = useState([]);
  const { items, changeItem, saving, basketError, isLoggingOut, vid, setVid } = useOutletContext();
  const basketBusy = saving || isLoggingOut;
  const [vendors, setVendors] = useState([]);
  const [quote, setQuote] = useState(null);
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const searchRequest = useRef(0);
  const previousFilters = useRef({ brand, category });
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [submittedQ, setSubmittedQ] = useState('');

  const handleSearch = async (requestedPage = 1, searchQuery = q) => {
    const requestId = ++searchRequest.current;

    setLoading(true);
    setError('');

    try {
      const data = await searchProducts({
        q: searchQuery,
        brand,
        category,
        page: requestedPage
      });

      if (requestId !== searchRequest.current) return;

      setResults(data.products);
      setPage(data.page);
      setTotalPages(data.totalPages);
      setSubmittedQ(searchQuery);
      setHasSearched(true);

    } catch (e) {
      if (requestId !== searchRequest.current) return;

      setError(e.message);
      setResults([]);
      setPage(1);
      setTotalPages(0);
      setHasSearched(true);

    } finally {
      if (requestId === searchRequest.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (previousFilters.current.brand === brand && previousFilters.current.category === category) {
      return;
    }

    previousFilters.current = { brand, category };

    handleSearch(1);
  }, [brand, category]);

  useEffect(() => {
    getVendors()
      .then((rows) => {
        setVendors(rows);

        const savedVendor = JSON.parse(
          localStorage.getItem('selectedVendor')
        );

        setVid((prev) => {
          const saved = rows.find(
            (vendor) => Number(vendor.vid) === Number(savedVendor)
          );

          if (saved) return saved.vid;
          
          if (rows.some((vendor) => vendor.vid === prev)) {
            return prev;
          }

          return rows.length ? rows[0].vid : null;
        });
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setQuote(null);
    if (!vid || items.length === 0) return;
    let current = true;
    quoteBasket(
      vid,
      items.map(({ pid, quantity }) => ({ pid, quantity })),
    )
      .then((q) => current && (setQuote(q), setError('')))
      .catch((e) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [vid, items]);

  return (
    <div className="shop-page">
      <header className="shop-header">
          <h1 className="logo">SmartCart</h1>

          {/* TODO: make this dynamic to update based on the step we're on */}
          <nav className="shop-nav">
              <Button text="01 SHOP" disabled={true} type="current" />
              <Button text="02 RECEIPT" disabled={true} type="notCurrent" />
              <Button text="03 COMPARE" disabled={true} type="notCurrent" />
          </nav>
      </header>
      <div className="shop-divider">
        <h1>CHECKOUT</h1>
        <h2>NO SCANNING, JUST TYPE, PICK & ADD</h2>
      </div>
      <p className="shop-subtitle">A LITTLE LESS SPENDING, A LITTLE MORE KNOWING</p>
      <div className="shop-terminal">
        <p className="shop-terminal-header">● SELF CHECKOUT</p>
        <div className="shop-content">
          <div className="shop-content-header">
            <h1>What's on your list?</h1>
            <h2>01 / FIND YOUR ITEMS</h2>
          </div>
          <SearchBar
            q={q}
            setQ={setQ}
            onSearch={() => handleSearch(1)}
          />
          <Filter 
            brand={brand}
            setBrand={setBrand}
            category={category}
            setCategory={setCategory}
          />
          <div className="results">
            {loading ? (
              <div className="no-products">
                <h1>Searching...</h1>
              </div>
            ) : !hasSearched ? (
              <div className="no-products">
                <h1>Start with one thing.</h1>
                <h2>
                  Milk, eggs, bread… find the exact brand and size
                  you’d put in your real basket.
                </h2>
              </div>
            ) : results.length === 0 ? (
              <div className="no-products">
                <h1>No options found.</h1>
                <h2>
                  Try another search or adjust your filters.
                </h2>
              </div>
            ) : (
              <div className="products">
                {results.map((r) => (
                <ProductCard
                  key={`${r.pid}-${r.vid}`}
                  brand={r.brand}
                  name={r.name}
                  size={`${r.quantity} ${r.unit}`}
                  price={r.price}
                  vendor={r.vendor}
                  onClick={() => changeItem(r.pid, 1)}
                  disabled={basketBusy}
                />
              ))}
              </div>
            )}
            {hasSearched && totalPages > 1 && (
              <div className="pagination">
                <button
                  disabled={page <= 1 || loading}
                  onClick={() => handleSearch(page - 1, submittedQ)}
                >
                  ← Previous
                </button>

                <span>
                  Page {page} of {totalPages}
                </span>

                <button
                  disabled={page >= totalPages || loading}
                  onClick={() => handleSearch(page + 1, submittedQ)}
                >
                  Next →
                </button>
              </div>
            )}
          </div>
          <div className="basket">
            {basketError && <p role="alert">{basketError}</p>}
            {saving && <p role="status">Saving basket…</p>}
            <BasketCard 
              items={items}
              onChangeItem={changeItem}
              disabled={basketBusy}
              vendors={vendors}
              vid={vid}
              setVid={setVid}
              quote={quote}
              onPrintReceipt={() =>
                navigate('/receipt', {
                  state: {
                    vid,
                    vendorName: vendors.find((vendor) => vendor.vid === vid)?.name,
                  },
                })
              }
            />
          </div>
        </div>
        <p className="shop-subtitle">TYPE IT. BAG IT. COMPARE IT.</p>
      </div>
    </div>
  );
}

export default ShopPage
