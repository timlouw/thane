import { css, registerGlobalStyles } from 'thane';
import theme from './theme.css';

// Global styles of a module that is not the entry: when it or its stylesheet changes, it runs again, and the
// sheets it registers replace the ones it registered before
registerGlobalStyles(
  theme,
  css`
    .hot-total {
      letter-spacing: 1px;
    }
  `,
);

export const themeName = 'plain';
