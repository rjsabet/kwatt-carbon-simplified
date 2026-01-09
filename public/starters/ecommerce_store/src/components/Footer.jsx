import React from 'react';

const Footer = () => {
    return (
        <footer style={{ marginTop: 'auto', borderTop: '1px solid var(--color-border)', padding: 'var(--spacing-2xl) 0', background: 'var(--color-bg)' }}>
            <div className="container">
                <div className="flex-between" style={{ flexDirection: 'column', gap: 'var(--spacing-lg)' }}>
                    <div className="logo" style={{ fontSize: 'var(--text-lg)' }}>STORE</div>
                    <div style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)', textAlign: 'center' }}>
                        © {new Date().getFullYear()} E-commerce Starter. All rights reserved.
                    </div>
                </div>
            </div>
        </footer>
    );
};

export default Footer;
