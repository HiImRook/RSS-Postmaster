# RSS PostMaster

A Discord bot that fetches posts from RSS feeds and displays them in Discord with engagement tracking.

## Features

- Fetches posts from any RSS feed (X, YouTube, TikTok, blogs, news sites, etc.)
- Displays posts natively in Discord with automatic previews
- Click tracking with live viewer lists showing who engaged with each post
- Administrator-only setup for security
- Role mentions for notifications
- Optional logging channel for engagement analytics
- Optimized in-memory processing for fast performance

## Setup

1. Install dependencies: `npm install`
2. Create a `.env` file with your Discord bot token: DISCORD_TOKEN=your_bot_token_here
3. Run the bot: `npm start` or `node bot.js`
4. Recommended: Use PM2 to keep the bot running: `pm2 start bot.js --name "rss-bot"`

## Usage

Use the `/setup` command (admin only) in Discord to configure RSS feeds:

- **RSS URL**: RSS feed from rss.app, X,YouTube, or any other RSS source
- **Channel**: Discord channel where posts will be sent
- **Options**: Choose "Posts only" or "Posts + replies + reposts"
- **Role**: Optional role to mention when new posts arrive
- **Log Channel**: Optional private channel to log engagement activity (recommended)

## Dependencies

- discord.js: Discord API wrapper
- rss-parser: RSS feed processing
- dotenv: Environment variable management
