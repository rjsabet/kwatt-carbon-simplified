import { useState, useEffect } from 'react';

export function useResponsive() {
    const [screenWidth, setScreenWidth] = useState(window.innerWidth);

    useEffect(() => {
        const handleResize = () => setScreenWidth(window.innerWidth);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    const deviceType = screenWidth < 768 ? 'mobile'
                     : screenWidth <= 1024 ? 'tablet'
                     : 'desktop';

    return {
        screenWidth,
        deviceType,
        isMobile: deviceType === 'mobile',
        isTablet: deviceType === 'tablet',
        isDesktop: deviceType === 'desktop',
        isMobileOrTablet: deviceType !== 'desktop'
    };
}
