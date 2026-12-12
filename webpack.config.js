const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');

module.exports = {
    mode: 'development',
    entry: {
        bundle: path.resolve(__dirname, 'src/index.js'),
        grow: path.resolve(__dirname, 'src/grow.js'),
    },
    devtool: 'inline-source-map',
    devServer: {
        static: {
            directory: path.resolve(__dirname, './dist')
        },
        port: 3000,
        open: true,
        hot: true,
        compress: true,
        historyApiFallback: true,
    },
    plugins: [
        new HtmlWebpackPlugin({
            title: 'Evolution Idea for Game',
            filename: 'index.html',
            template: 'src/template.html',
            chunks: ['bundle'],
        }),
        new HtmlWebpackPlugin({
            title: 'Grow a hippo',
            filename: 'grow.html',
            template: 'src/grow.html',
            chunks: ['grow'],
        }),
    ],
    output: {
        path: path.resolve(__dirname, 'dist'),
        filename: '[name].[contenthash].js',
        clean: true, 
    },
    module: {
        rules: [{
            test :/\.css$/i,
            use: ['style-loader', 'css-loader']
        }],
    },
    optimization: {
        splitChunks: {
            chunks: 'all'
        }
    },
};