/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'localhost:3002' }],
        destination: 'http://192.168.2.16:3002/:path*',
        permanent: false,
      },
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'localhost:3001' }],
        destination: 'http://192.168.2.16:3001/:path*',
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
