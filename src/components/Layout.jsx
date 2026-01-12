import React, { useState, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { TopBar } from './TopBar';
import { Modal } from './Modal';
import { Smartphone } from 'lucide-react';

export function Layout() {
    const location = useLocation();
    const [showMobileModal, setShowMobileModal] = useState(false);

    useEffect(() => {
        const checkMobile = () => {
            // Check if user already acknowledged the mobile modal
            if (localStorage.getItem('carbon_mobile_acknowledged') === 'true') {
                setShowMobileModal(false);
                return;
            }

            // Skip modal for Editor page - it handles its own responsive layout
            const isEditorPage = location.pathname.startsWith('/editor');
            if (isEditorPage) {
                setShowMobileModal(false);
                return;
            }

            const userAgent = navigator.userAgent || navigator.vendor || window.opera;
            if (/android/i.test(userAgent) || /iPad|iPhone|iPod/.test(userAgent) && !window.MSStream) {
                setShowMobileModal(true);
            } else if (window.innerWidth < 768) {
                // Also check screen width as fallback
                setShowMobileModal(true);
            }
        };

        checkMobile();
    }, [location.pathname]);

    const handleMobileModalClose = () => {
        localStorage.setItem('carbon_mobile_acknowledged', 'true');
        setShowMobileModal(false);
    };

    return (
        <div className="layout" style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
            <TopBar />
            <main style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <Outlet />
            </main>

            {/* Mobile Experience Modal */}
            <Modal
                isOpen={showMobileModal}
                onClose={handleMobileModalClose}
                title="Mobile App Coming Soon"
                footer={
                    <button
                        onClick={handleMobileModalClose}
                        className="btn btn-primary"
                        style={{ width: '100%' }}
                    >
                        Got it
                    </button>
                }
            >
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '1rem' }}>
                    <div style={{
                        width: '64px',
                        height: '64px',
                        borderRadius: '50%',
                        background: 'rgba(119, 123, 214, 0.1)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                    }}>
                        <Smartphone size={32} style={{ color: 'var(--accent-primary)' }} />
                    </div>
                    <div>
                        <p style={{ fontSize: '1rem', fontWeight: 500, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                            Optimized for Desktop
                        </p>
                        <p style={{ fontSize: '0.875rem' }}>
                            Carbon is currently designed for desktop usage to give you the best development experience.
                        </p>
                        <p style={{ fontSize: '0.875rem', marginTop: '1rem', color: 'var(--accent-primary)' }}>
                            We are working hard on a dedicated mobile app to bring the full power of Carbon to your phone! In the meantime we did our best to make the mobile view experience seamless but there may be bugs. Thanks again for trying Carbon!
                        </p>
                    </div>
                </div>
            </Modal>
        </div>
    );
}
