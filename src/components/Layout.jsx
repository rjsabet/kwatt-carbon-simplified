import React from 'react';
import { Outlet } from 'react-router-dom';
import { TopBar } from './TopBar';

export function Layout() {
    return (
        <div className="layout" style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
            <TopBar />
            <main style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <Outlet />
            </main>
        </div>
    );
}
