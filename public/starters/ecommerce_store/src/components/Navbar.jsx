import React from 'react';
import { Link } from 'react-router-dom';
import { ShoppingCart } from 'lucide-react';

const Navbar = () => {
    return (
        <nav style={{
            borderBottom: '1px solid var(--border-primary)',
            padding: 'var(--space-4) 0',
            backgroundColor: 'rgba(255, 255, 255, 0.8)',
            backdropFilter: 'blur(10px)',
            position: 'sticky',
            top: 0,
            zIndex: 100
        }}>
            <div className="container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Link to="/" style={{ fontSize: '20px', fontWeight: '600', color: 'var(--accent-primary)' }}>
                    STORE
                </Link>
                <div style={{ display: 'flex', gap: 'var(--space-4)' }}>
                    <Link to="/" style={{ color: 'var(--text-secondary)', fontSize: '14px', fontWeight: '500' }}>Products</Link>
                    <Link to="/cart" style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--text-primary)' }}>
                        <ShoppingCart size={20} />
                        <span style={{ fontSize: '14px', fontWeight: '600' }}>Cart</span>
                    </Link>
                </div>
            </div>
        </nav>
    );
};

export default Navbar;
