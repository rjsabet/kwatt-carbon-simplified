import React from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import Home from './pages/Home';
import ProductPage from './pages/ProductPage';
import Cart from './pages/Cart';
import CartDrawer from './components/CartDrawer';
import { useCart } from './context/CartContext';

// Inner component to access context
const AppContent = () => {
    const { setIsCartOpen } = useCart();

    return (
        <div className="app-container">
            <Navbar onOpenCart={() => setIsCartOpen(true)} />
            <main className="main-content">
                <Routes>
                    <Route path="/" element={<Home />} />
                    <Route path="/product/:id" element={<ProductPage />} />
                    <Route path="/cart" element={<Cart />} />
                </Routes>
            </main>
            <Footer />
            <CartDrawer />
        </div>
    );
};

function App() {
    return (
        <Router>
            <AppContent />
        </Router>
    );
}

export default App;
