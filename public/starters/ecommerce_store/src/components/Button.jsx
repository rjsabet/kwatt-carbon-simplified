import React from 'react';
import clsx from 'clsx';
import { Link } from 'react-router-dom';

const Button = ({
    children,
    variant = 'primary',
    className,
    to,
    icon: Icon,
    ...props
}) => {
    const baseClass = 'btn';
    const variantClass = variant === 'primary' ? 'btn-primary' : 'btn-secondary';

    const content = (
        <>
            {children}
            {Icon && <Icon size={18} />}
        </>
    );

    if (to) {
        return (
            <Link
                to={to}
                className={clsx(baseClass, variantClass, className)}
                {...props}
            >
                {content}
            </Link>
        );
    }

    return (
        <button
            className={clsx(baseClass, variantClass, className)}
            {...props}
        >
            {content}
        </button>
    );
};

export default Button;
