import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingCart, Menu, X, ShoppingBag } from 'lucide-react';

const Navbar = ({ onOpenCart }) => {
    const [isScrolled, setIsScrolled] = useState(false);

    useEffect(() => {
        const handleScroll = () => {
            setIsScrolled(window.scrollY > 20);
        };
        window.addEventListener('scroll', handleScroll);
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    return (
        <nav className="navbar">
            <div className="nav-content">
                <Link to="/" className="logo">
                    <ShoppingBag size={24} color="var(--color-primary)" />
                    <span>STORE</span>
                </Link>

                <div className="nav-links">
                    <Link to="/" className="nav-link">Products</Link>

                    <button
                        onClick={onOpenCart}
                        className="btn-icon"
                        aria-label="Open cart"
                    >
                        <ShoppingCart size={20} />
                    </button>
                </div>
            </div>
        </nav>
    );
};

export default Navbar;
