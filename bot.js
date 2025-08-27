const { Client, GatewayIntentBits, SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js')
require('dotenv').config()
const Parser = require('rss-parser')

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
})

const parser = new Parser()
const feedConfigs = new Map()
const processedPosts = new Set()
const postClicks = new Map()
const POLL_INTERVAL = 5 * 60 * 1000

function cleanupOldPosts() {
  const now = Date.now()
  const TWO_WEEKS = 14 * 24 * 60 * 60 * 1000
  
  for (const [link, data] of postClicks) {
    if (now - data.timestamp > TWO_WEEKS) {
      postClicks.delete(link)
    }
  }
}

async function pollFeeds() {
  try {
    for (const [guildId, configs] of feedConfigs) {
      for (const config of configs) {
        try {
          const feed = await parser.parseURL(config.rssUrl)

          for (const item of feed.items.slice(0, 1)) {
            const postId = item.guid || item.link
            if (processedPosts.has(postId)) continue

            processedPosts.add(postId)
            await postToDiscord(config, item)
          }
        } catch (error) {
          console.error(`Error polling feed ${config.rssUrl}:`, error)
        }
      }
    }
    
    if (processedPosts.size > 1000) {
      const entries = Array.from(processedPosts)
      processedPosts.clear()
      entries.slice(-500).forEach(id => processedPosts.add(id))
    }
  } catch (error) {
    console.error('Feed polling error:', error)
  }
}

async function postToDiscord(config, item) {
  try {
    const channel = await client.channels.fetch(config.channelId)
    if (!channel) return

    const xLink = item.link || item.guid

    const button = new ActionRowBuilder()
      .addComponents(
        new ButtonBuilder()
          .setCustomId(`view_post_${xLink}`)
          .setLabel('🟢 Engage Here')
          .setStyle(ButtonStyle.Success)
      )

    let messageContent = xLink
    if (config.roleId) {
      messageContent = `<@&${config.roleId}>\n${xLink}`
    }

    const message = await channel.send({
      content: messageContent,
      components: [button]
    })

    postClicks.set(xLink, { messageId: message.id, channelId: channel.id, viewers: new Set(), logChannelId: config.logChannelId, timestamp: Date.now() })

    console.log(`Posted to ${channel.name}: ${item.title || 'Untitled post'}`)
  } catch (error) {
    console.error('Error posting to Discord:', error)
  }
}

const setupCommand = new SlashCommandBuilder()
  .setName('setup')
  .setDescription('Setup RSS feed monitoring')
  .addStringOption(option =>
    option.setName('rss_url')
      .setDescription('RSS feed URL from rss.app or other RSS source')
      .setRequired(true))
  .addChannelOption(option =>
    option.setName('channel')
      .setDescription('Channel to post updates')
      .setRequired(true))
  .addStringOption(option =>
    option.setName('options')
      .setDescription('What to include')
      .setRequired(true)
      .addChoices(
        { name: 'Posts only (recommended)', value: 'posts_only' },
        { name: 'Posts + replies + reposts', value: 'all' }
      ))
  .addRoleOption(option =>
    option.setName('role')
      .setDescription('Role to mention (optional)')
      .setRequired(false))
  .addChannelOption(option =>
    option.setName('log_channel')
      .setDescription('Channel to log click activity (optional)')
      .setRequired(false))

client.once('ready', async () => {
  try {
    console.log(`Logged in as ${client.user.tag}`)
    await client.application.commands.set([setupCommand])
    console.log('Slash command registered')

    setInterval(pollFeeds, POLL_INTERVAL)
    setInterval(cleanupOldPosts, 30 * 60 * 1000)
    console.log('RSS feed polling started')

    client.user.setPresence({
      activities: [{ name: 'RSS feeds', type: 'WATCHING' }],
      status: 'online'
    })
  } catch (error) {
    console.error('Ready event error:', error)
  }
})

client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isCommand() && interaction.commandName === 'setup') {
      if (!interaction.member.permissions.has('Administrator')) {
        await interaction.reply({
          content: '❌ Only administrators can use this command.',
          flags: 64
        })
        return
      }

      const rssUrl = interaction.options.getString('rss_url')
      const channel = interaction.options.getChannel('channel')
      const options = interaction.options.getString('options')
      const role = interaction.options.getRole('role')
      const logChannel = interaction.options.getChannel('log_channel')

      if (!rssUrl.includes('.xml') && !rssUrl.includes('rss') && !rssUrl.includes('feed')) {
        await interaction.reply({
          content: 'Please provide a valid RSS feed URL',
          flags: 64
        })
        return
      }

      const config = {
        rssUrl,
        channelId: channel.id,
        options,
        roleId: role ? role.id : null,
        logChannelId: logChannel ? logChannel.id : null,
        guildId: interaction.guildId
      }

      if (!feedConfigs.has(interaction.guildId)) {
        feedConfigs.set(interaction.guildId, [])
      }
      feedConfigs.get(interaction.guildId).push(config)

      let responseText = `✅ RSS feed setup complete!\n**Feed:** ${rssUrl}\n**Channel:** <#${channel.id}>\n**Options:** ${options}`
      if (role) {
        responseText += `\n**Role mentions:** <@&${role.id}>`
      }
      if (logChannel) {
        responseText += `\n**Log channel:** <#${logChannel.id}>`
      }

      await interaction.reply({ content: responseText, flags: 64 })

      try {
        const testFeed = await parser.parseURL(rssUrl)
        console.log(`Feed validated: ${testFeed.title}`)
      } catch (error) {
        await interaction.followUp({
          content: '⚠️ Warning: Could not validate RSS feed. Please check the URL.',
          flags: 64
        })
      }
    }

    if (interaction.isButton() && interaction.customId.startsWith('view_post_')) {
      if (interaction.replied || interaction.deferred) return
      
      try {
        await interaction.deferReply({ flags: 64 })
      } catch (deferError) {
        console.error('Interaction expired or invalid:', deferError.message)
        return
      }
      
      const xLink = interaction.customId.replace('view_post_', '')
      const userId = interaction.user.id

      const postData = postClicks.get(xLink)
      if (!postData) {
        await interaction.editReply({ content: 'Post data not found.' })
        return
      }

      const isFirstClick = !postData.viewers.has(userId)

      if (isFirstClick) {
        postData.viewers.add(userId)

        const viewersList = Array.from(postData.viewers).map(id => `<@${id}>`).join(', ')

        try {
          const channel = await client.channels.fetch(postData.channelId)
          const message = await channel.messages.fetch(postData.messageId)

          let updatedContent = message.content
          if (updatedContent.includes('👀 **Viewed by:**')) {
            updatedContent = updatedContent.replace(/👀 \*\*Viewed by:\*\* .+/g, `👀 **Viewed by:** ${viewersList}`)
          } else {
            updatedContent = `${updatedContent}\n\n👀 **Viewed by:** ${viewersList}`
          }

          await message.edit({
            content: updatedContent,
            components: message.components
          })

          if (postData.logChannelId) {
            try {
              const logChannel = await client.channels.fetch(postData.logChannelId)
              await logChannel.send(`👀 <@${userId}> viewed: ${xLink}`)
            } catch (error) {
              console.error('Error logging to channel:', error)
            }
          }
        } catch (error) {
          console.error('Error updating message:', error)
        }
      }

      await interaction.editReply({
        content: `Click here to view the post: ${xLink}`
      })
    }

  } catch (error) {
    console.error('Interaction error:', error.message)
    if (!interaction.replied && !interaction.deferred) {
      try {
        await interaction.reply({
          content: 'An error occurred while processing your request.',
          flags: 64
        })
      } catch (followupError) {
        console.error('Interaction expired:', followupError.message)
      }
    }
  }
})

const TOKEN = process.env.DISCORD_TOKEN
try {
  client.login(TOKEN)
} catch (error) {
  console.error('Login error:', error)
}