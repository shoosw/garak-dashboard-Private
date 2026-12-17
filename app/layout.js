import './globals.css';

export const metadata = {
  title: '도매시장 경매가 대시보드',
  description: '전국 공영도매시장 품목별 경락가격',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
