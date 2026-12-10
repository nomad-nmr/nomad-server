import moment from 'moment'
import { validationResult } from 'express-validator'

import Experiment from '../../models/experiment.js'
import Claim from '../../models/claim.js'
import Group from '../../models/group.js'
import User from '../../models/user.js'
import Instrument from '../../models/instrument.js'
import Grant from '../../models/grant.js'
import {
  checkDuplicate,
  getGrantInfo,
  getSearchParams,
  getSearchParamsClaims
} from '../../utils/accountsUtils.js'

export async function getCosts(req, res) {
  const { dateRange, useMultiplier, groupAccounts } = req.query
  let { groupId } = req.query
  try {
    if (req.user.accessLevel !== 'admin' && !req.user.accountsAccess) {
      return res.status(403).json({ message: 'Access denied' })
    }

    if (groupAccounts === 'true' && groupId !== 'undefined') {
      groupId = req.user.group.toString()
    }

    const searchParams = getSearchParams(dateRange)
    const searchParamsClaims = getSearchParamsClaims(dateRange)

    const resData = []
    const instrumentList = await Instrument.find({ isActive: true }, 'name cost').sort('name')

    let groupName

    if (groupId === 'undefined') {
      //each entry of the table is group
      const groupList = await Group.find({ isActive: true }, 'groupName')

      await Promise.all(
        groupList.map(async entry => {
          const newEntry = { name: entry.groupName, costsPerInstrument: [], totalCost: 0 }

          //adding group or user into search parameters
          const entrySearchParams = {}
          const entrySearchParamsClaims = {}
          entrySearchParams.$and = [...searchParams.$and, { 'group.id': entry._id }]
          entrySearchParamsClaims.$and = [...searchParamsClaims.$and, { group: entry._id }]

          const expArray = await Experiment.find(
            entrySearchParams,
            'instrument totalExpTime datasetName'
          )
          const claimsArray = await Claim.find(entrySearchParamsClaims, 'instrument expTime')

          //experiments of one sample share the same datasetName
          newEntry.samplesCount = new Set(expArray.map(exp => exp.datasetName)).size

          instrumentList.forEach((i, index) => {
            const filteredExpArray = expArray.filter(exp => exp.instrument.name === i.name)
            const filteredClaimsArray = claimsArray.filter(
              claim => claim.instrument.toString() === i._id.toString()
            )
            const expTimeAuto = getExpTimeSum(filteredExpArray)
            const expTimeClaims = filteredClaimsArray.reduce(
              (sum, claim) => sum + Number(claim.expTime),
              0
            )
            const totalExpTime = moment.duration(expTimeAuto).asHours() + expTimeClaims
            const cost = Math.round(totalExpTime * i.cost * 100) / 100
            newEntry.costsPerInstrument.push({
              instrument: i.name,
              expTimeClaims,
              expTimeAuto,
              cost
            })
            newEntry.totalCost += cost
          })
          resData.push(newEntry)
        })
      )
    } else {
      //each entry of the table is user
      if (groupId !== 'all') {
        //add the groupid filter if all users are not requested
        searchParams.$and = [...searchParams.$and, { 'group.id': groupId }]
        searchParamsClaims.$and = [...searchParamsClaims.$and, { group: groupId }]
      }

      const expArray = await Experiment.find(searchParams, 'instrument totalExpTime user datasetName')
      const claimsArray = await Claim.find(searchParamsClaims, 'instrument expTime user')

      //getting list of users out of experiment array
      //to make sure that lists include users that have been moved to a different group
      const usrSet = new Set()
      expArray.forEach(exp => usrSet.add(exp.user.id.toString()))
      claimsArray.forEach(claim => usrSet.add(claim.user.toString()))
      const usrArray = Array.from(usrSet)

      await Promise.all(
        usrArray.map(async usrId => {
          const user = await User.findById(usrId).populate('group', 'groupName')
          const grantInfo = await getGrantInfo(usrId, user.group)

          let grant
          if (grantInfo) {
            grant = await Grant.findById(grantInfo.grantId)
          }

          const usrInactive = !user.isActive || user.group._id.toString() !== groupId
          const newEntry = {
            name: `${user.username} - ${user.fullName}`,
            groupName: user.group.groupName,
            grantCode: grant && grant.grantCode,
            costsPerInstrument: [],
            totalCost: 0,
            samplesCount: new Set(
              expArray
                .filter(exp => exp.user.id.toString() === usrId)
                .map(exp => exp.datasetName)
            ).size
          }

          if (groupId !== 'all') {
            newEntry.name += `${usrInactive ? '(Inactive)' : ''}`

            const group = await Group.findById(groupId, 'groupName')
            groupName = group.groupName
          }

          instrumentList.forEach(i => {
            const filteredExpArray = expArray.filter(
              exp => exp.instrument.name === i.name && exp.user.id.toString() === usrId
            )
            const filteredClaimsArray = claimsArray.filter(
              claim =>
                claim.instrument.toString() === i._id.toString() && claim.user.toString() === usrId
            )
            const expTimeAuto = getExpTimeSum(filteredExpArray)
            const expTimeClaims = filteredClaimsArray.reduce(
              (sum, claim) => sum + Number(claim.expTime),
              0
            )
            const totalExpTime = moment.duration(expTimeAuto).asHours() + expTimeClaims
            const cost = Math.round(totalExpTime * i.cost * 100) / 100

            newEntry.costsPerInstrument.push({
              instrument: i.name,
              expTimeClaims,
              expTimeAuto,
              cost
            })
            newEntry.totalCost += cost
          })

          if (useMultiplier === 'true' && grantInfo) {
            newEntry.totalCost = newEntry.totalCost * grantInfo.multiplier
          }

          resData.push(newEntry)
        })
      )
    }

    //Calculation of the last row (Total) sum of columns
    const totalEntry = {
      name: 'Total',
      costsPerInstrument: [],
      totalCost: 0,
      samplesCount: resData.reduce((sum, row) => sum + row.samplesCount, 0)
    }

    if (resData.length === 0) {
      return res.send([])
    }

    resData[0].costsPerInstrument.forEach((col, colIndex) => {
      const expTimeClaimsSumArr = []
      const costSumArr = []
      const expTimeAutoSumArr = []
      resData.forEach(row => {
        expTimeClaimsSumArr.push(row.costsPerInstrument[colIndex].expTimeClaims)
        costSumArr.push(row.costsPerInstrument[colIndex].cost)
        expTimeAutoSumArr.push(
          moment.duration(row.costsPerInstrument[colIndex].expTimeAuto).asSeconds()
        )
      })
      totalEntry.costsPerInstrument.push({
        instrument: col.instrument,
        expTimeClaims: expTimeClaimsSumArr.reduce((a, b) => a + b, 0),
        cost: Math.round(costSumArr.reduce((a, b) => a + b, 0) * 100) / 100,
        expTimeAuto: moment
          .duration(
            expTimeAutoSumArr.reduce((a, b) => a + b, 0),
            'seconds'
          )
          .format('HH:mm:ss', { trim: false })
      })
    })

    resData.forEach(row => {
      totalEntry.totalCost += row.totalCost
      row.totalCost = Math.round(row.totalCost * 100) / 100
    })

    //sorting response data alphabetically
    resData.sort((a, b) => {
      const groupComparison = (a.groupName || '').localeCompare(b.groupName || '')
      if (groupComparison !== 0) {
        return groupComparison // If groupName is different, use it for sorting
      }
      return a.name.localeCompare(b.name) // Otherwise, sort by username
    })

    totalEntry.totalCost = Math.round(totalEntry.totalCost * 100) / 100

    res.send({ tableData: [...resData, totalEntry], groupName })
  } catch (error) {
    console.log(error)
    res.sendStatus(500)
  }
}

//Helper function to calculate sums of ExpT
const getExpTimeSum = expArr => {
  const expTimeSum = moment.duration()
  expArr.forEach(exp => {
    expTimeSum.add(exp.totalExpTime)
  })
  return expTimeSum.format('HH:mm:ss', { trim: false })
}

export async function getInstrumentsCosting(req, res) {
  try {
    const resData = await Instrument.find({ isActive: true }, 'name cost')
    res.send(resData)
  } catch (error) {
    console.log(error)
    res.sendStatus(500)
  }
}

export async function putInstrumentsCosting(req, res) {
  try {
    const instrumentsArray = Object.keys(req.body)
    await Promise.all(
      instrumentsArray.map(async i => {
        await Instrument.findOneAndUpdate({ name: i }, { $set: { cost: req.body[i] } })
      })
    )
    res.send()
  } catch (error) {
    console.log(error)
    res.sendStatus(500)
  }
}

export async function postGrant(req, res) {
  const errors = validationResult(req)
  const { grantCode, description, include, multiplier } = req.body

  try {
    if (!errors.isEmpty()) {
      return res.status(422).send(errors)
    }

    const grants = await Grant.find({ archived: { $ne: true } })
    if (checkDuplicate(include, grants)) {
      return res.status(409).send({
        message: 'Submitted grant includes user or group that has been added on a different grant'
      })
    }

    const newGrantObj = {
      grantCode: grantCode.toUpperCase(),
      description,
      include,
      multiplier
    }

    const grant = new Grant(newGrantObj)
    const grantObj = await grant.save()
    res.status(200).json({ ...grantObj._doc, key: grantObj._id })
  } catch (error) {
    console.log(error)
    res.sendStatus(500)
  }
}

export async function getGrants(req, res) {
  try {
    const grants = await Grant.find({})
    const resData = grants.map(grant => ({ ...grant._doc, key: grant._doc._id }))
    res.status(200).json(resData)
  } catch (error) {
    console.log(error)
    res.sendStatus(500)
  }
}

export async function deleteGrant(req, res) {
  try {
    const grant = await Grant.findByIdAndDelete(req.params.grantId)
    res.status(200).json({ grantId: grant._id })
  } catch (error) {
    console.log(error)
    res.sendStatus(500)
  }
}

export async function putGrant(req, res) {
  const { description, multiplier, include, _id } = req.body
  try {
    const grants = await Grant.find({ archived: { $ne: true } })
    if (checkDuplicate(include, grants, _id)) {
      return res.status(409).send({
        message: 'Submitted grant includes user or group that has been added on a different grant'
      })
    }

    const updatedGrant = await Grant.findByIdAndUpdate(req.body._id, {
      description,
      include,
      multiplier
    })

    if (!updatedGrant) {
      return res.sendStatus(404)
    }

    res.status(200).json({ ...updatedGrant._doc, key: updatedGrant._id })
  } catch (error) {
    console.log(error)
    res.sendStatus(500)
  }
}

export async function archiveGrant(req, res) {
  try {
    // returnDocument is set to 'after' globally in server.js and tests/fixtures/db.js,
    // so this resolves to the updated document without passing { new: true }
    const grant = await Grant.findByIdAndUpdate(req.params.grantId, { archived: true })
    if (!grant) {
      return res.sendStatus(404)
    }
    res.status(200).json({ ...grant._doc, key: grant._id })
  } catch (error) {
    console.log(error)
    res.sendStatus(500)
  }
}

export async function getGrantsCosts(req, res) {
  try {
    if (req.user.accessLevel !== 'admin' && !req.user.accountsAccess) {
      return res.status(403).json({ message: 'Access denied' })
    }

    const { dateRange, groupAccounts, showArchived, archivedGrants } = req.query
    const searchParams = getSearchParams(dateRange)
    const searchParamsClaims = getSearchParamsClaims(dateRange)
    const selectedArchivedIds = archivedGrants ? archivedGrants.split(',').filter(Boolean) : []

    let grants = await Grant.find(
      showArchived === 'true' ? { archived: true } : { archived: { $ne: true } }
    )

    if (groupAccounts === 'true') {
      grants = await Promise.all(
        grants.map(async grant => {
          for (const i of grant.include) {
            if (i.isGroup) {
              if (i.id.toString() === req.user.group.toString()) return grant
            } else {
              const user = await User.findById(i.id, 'group')
              if (user && user.group.toString() === req.user.group.toString()) return grant
            }
          }
          return null
        })
      )

      grants = grants.filter(grant => grant !== null) // filter out null values
    }

    const grantsCosts = await Promise.all(
      grants.map(async grant => {
        // archived grants are listed for selection but only costed once the user
        // ticks them and re-submits, since costing can be expensive over a wide range
        if (showArchived === 'true' && !selectedArchivedIds.includes(grant._id.toString())) {
          return {
            ...grant._doc,
            costExps: 0,
            costClaims: 0,
            usersArray: [],
            totalCost: 0,
            calculated: false,
            key: grant._id.toString()
          }
        }

        const entrySearchParams = {
          $and: [...searchParams.$and, { 'grantCosting.grantId': grant._id }]
        }
        const entrySearchParamsClaims = {
          $and: [...searchParamsClaims.$and, { 'grantCosting.grantId': grant._id }]
        }
        const usersIdSet = new Set()

        const experiments = await Experiment.find(entrySearchParams, 'grantCosting user')
        const costExps =
          Math.round(
            experiments.reduce((accu, exp) => {
              usersIdSet.add(exp.user.id.toString())
              return accu + exp.grantCosting.cost
            }, 0) * 100
          ) / 100

        const claims = await Claim.find(entrySearchParamsClaims, 'grantCosting user')
        const costClaims =
          Math.round(
            claims.reduce((accu, claim) => {
              usersIdSet.add(claim.user._id.toString())
              return accu + claim.grantCosting.cost
            }, 0) * 100
          ) / 100

        const usersArray = await getUsersArr(usersIdSet)

        return {
          ...grant._doc,
          costExps,
          costClaims,
          usersArray,
          totalCost: costExps + costClaims,
          calculated: true,
          key: grant._id.toString()
        }
      })
    )

    // the "no grant assigned" scan is unrelated to archived grants, so it's skipped
    // in archived mode rather than reported alongside costs that weren't calculated
    let noGrantsData = { expsCount: 0, claimsCount: 0, users: [] }

    if (showArchived !== 'true') {
      //looking for experiments and claims with no grant ID defined
      const noGrantSearchParams = {
        $and: [...searchParams.$and, { 'grantCosting.grantId': { $exists: false } }]
      }

      const noGrantSearchParamsClaims = {
        $and: [...searchParamsClaims.$and, { 'grantCosting.grantId': { $exists: false } }]
      }

      if (groupAccounts === 'true') {
        noGrantSearchParams.$and.push({ 'group.id': req.user.group.toString() })
        noGrantSearchParamsClaims.$and.push({ group: req.user.group.toString() })
      }

      const usersIdSet = new Set()

      const noGrantExps = await Experiment.find(noGrantSearchParams, 'grantCosting user group')
      const noGrantClaims = await Claim.find(noGrantSearchParamsClaims, 'grantCosting user group')

      noGrantExps.forEach(exp =>
        usersIdSet.add(exp.user.id.toString() + '@' + exp.group.id.toString())
      )
      noGrantClaims.forEach(claim =>
        usersIdSet.add(claim.user._id.toString() + '@' + claim.group.toString())
      )

      const noGrantUsersArray = await Promise.all(
        Array.from(usersIdSet).map(async id => {
          const [usrId, grpId] = id.split('@')
          const user = await User.findById(usrId, 'username fullName')
          const group = await Group.findById(grpId, 'groupName')
          return {
            username: user.username,
            fullName: user.fullName,
            group: group.groupName
          }
        })
      )

      noGrantsData = {
        expsCount: noGrantExps.length,
        claimsCount: noGrantClaims.length,
        users: noGrantUsersArray
      }
    }

    res.status(200).json({ grantsCosts, noGrantsData })
  } catch (error) {
    console.log(error)
    res.sendStatus(500)
  }
}

// helper function that co

const getUsersArr = async usersIdSet => {
  const usersArray = await Promise.all(
    Array.from(usersIdSet).map(async userId => {
      const user = await User.findById(userId, 'username fullName')
      return user
    })
  )
  return Promise.resolve(usersArray)
}
