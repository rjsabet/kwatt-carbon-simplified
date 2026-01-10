import React from 'react';

const Footer = () => {
    return (
        <footer style={{
            borderTop: '1px solid var(--border-primary)',
            padding: 'var(--space-8) 0',
            marginTop: 'var(--space-12)',
            backgroundColor: 'var(--bg-secondary)'
        }}>
            <div className="container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                    <h3 style={{ fontSize: '16px', marginBottom: 'var(--space-2)' }}>STORE</h3>
                    <p className="text-secondary text-small">© 2024 Store Inc.</p>
                </div>
                <div style={{ display: 'flex', gap: 'var(--space-5)' }}>
                    <span className="text-secondary text-small">Privacy</span>
                    <span className="text-secondary text-small">Terms</span>
                    <span className="text-secondary text-small">Carrers</span>
                </div>
            </div>
        </footer>
    );
};

export default Footer;
