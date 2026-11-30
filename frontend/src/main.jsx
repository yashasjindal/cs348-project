import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import ShopPage from './pages/ShopPage.jsx';
import ReceiptPage from './pages/Receipt.jsx';
import ComparePage from './pages/ComparisonPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import AccountLayout from './components/AccountLayout.jsx';
import SelectStorePage from './pages/SelectStore.jsx'
import './App.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<AccountLayout />}>
          <Route path="/select-store" element={<SelectStorePage />} />
          <Route path="/shop" element={<ShopPage />} />
          <Route path="/receipt" element={<ReceiptPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="*" element={<Navigate to="/shop" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
