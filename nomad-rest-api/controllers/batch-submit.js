import { validationResult } from 'express-validator'
import moment from 'moment-timezone'

import Rack from '../models/rack.js'
import Instrument from '../models/instrument.js'
import Experiment from '../models/experiment.js'
import ParameterSet from '../models/parameterSet.js'
import Group from '../models/group.js'
import { getSubmitter } from '../server.js'
import { getIO } from '../socket.js'

//delay of the book command emitted upon resubmission
//it allows the client to process the delete command first
const BOOK_DELAY = 15000

//A private rack is visible to 'admin' users and to members of the rack's own group;
//'admin-b'/'user'/'user-b' users are excluded unless they belong to that group.
//Unauthenticated requests never see private racks.
const canViewPrivateRack = (rack, user) => {
  if (!user) {
    return false
  }
  if (user.accessLevel === 'admin') {
    return true
  }
  if (!rack.group || !user.group) {
    return false
  }
  const rackGroupId = rack.group._id ? rack.group._id : rack.group
  return rackGroupId.toString() === user.group.toString()
}

export const getRacks = async (req, res) => {
  try {
    const racks = await Rack.find({}).populate('group', 'groupName').sort({ isOpen: 'desc' })
    if (!racks) {
      return res.status(404).send('Racks not found!')
    }

    //Updating status of submitted samples
    await Promise.all(
      racks.map(async (rack, rackIndex) => {
        if (!rack.isOpen) {
          await Promise.all(
            rack.samples.map(async (sample, sampleIndex) => {
              //If sample status in the rack as stored in DB is 'Submitted'
              //the current status gets updated from History table
              if (sample.status === 'Submitted') {
                let newStatus = 'Submitted'
                for (let i = 0; i < sample.exps.length; i++) {
                  const expNo = (10 + i).toString()
                  const { status } = await Experiment.findOne(
                    { expId: sample.dataSetName + '-' + expNo },
                    'status'
                  )
                  if (status !== 'Booked' && newStatus !== 'Error' && newStatus !== 'Running') {
                    //if experiment is not stored in history table after booking
                    //Status 'Available' get to history table from tracker
                    // Front end code does not know this status an thus we change it here to 'Booked'
                    if (status === 'Available') {
                      newStatus = 'Booked'
                    } else {
                      newStatus = status
                    }
                  }
                }
                racks[rackIndex].samples[sampleIndex].status = newStatus
              }
            })
          )
        }
      })
    )

    const visibleRacks = racks.filter(rack => !rack.private || canViewPrivateRack(rack, req.user))

    res.send(visibleRacks)
  } catch (error) {
    console.log(error)
    res.status(500).send({ error: 'API error' })
  }
}

export const postRack = async (req, res) => {
  const errors = validationResult(req)

  try {
    if (req.body.instrument) {
      const rack = await Rack.findOne({ instrument: req.body.instrument, isOpen: true }).populate(
        'instrument'
      )
      if (rack) {
        errors.errors.push({
          msg: `Error: Rack for instrument ${rack.instrument.name} is already open`
        })
      }
    }

    if (!errors.isEmpty()) {
      return res.status(422).send(errors)
    }

    const mainTitle = req.body.title.toUpperCase()
    const title = req.body.sampleJet ? mainTitle + ' [SampleJet]' : mainTitle
    const newRackObj = { ...req.body, title }

    if (req.body.rackType === 'Instrument' && !req.body.sampleJet) {
      await Instrument.findByIdAndUpdate(req.body.instrument, {
        rackOpen: true,
        available: false
      })
    }

    const newRack = new Rack(newRackObj)
    await newRack.save()
    res.status(200).json(newRack)
  } catch (error) {
    console.log(error)
    res.status(500).send({ error: 'API error' })
  }
}

export const closeRack = async (req, res) => {
  const { rackId } = req.params
  try {
    const rack = await Rack.findByIdAndUpdate(rackId, { isOpen: false })
    if (!rack) {
      return res.status(404).send('Rack not found!')
    }
    if (rack.rackType === 'Instrument' && !rack.sampleJet) {
      await Instrument.findByIdAndUpdate(rack.instrument, { rackOpen: false })
    }
    res.status(200).json(rack._id)
  } catch (error) {
    console.log(error)
    res.status(500).send({ error: 'API error' })
  }
}

export const deleteRack = async (req, res) => {
  const { rackId } = req.params
  try {
    const rack = await Rack.findByIdAndDelete(rackId)
    if (!rack) {
      return res.status(404).send('Rack not found!')
    }
    res.status(200).json(rack._id)
  } catch (error) {
    console.log(error)
    res.status(500).send({ error: 'API error' })
  }
}

export const addSample = async (req, res) => {
  const { rackId } = req.params

  try {
    const rack = await Rack.findById(rackId).populate('instrument', 'name')
    if (!rack) {
      return res.status(404).send('Rack not found!')
    }
    const { samples } = rack
    samples.sort((a, b) => b.slot - a.slot)
    const slotStart = rack.startFrom ? rack.startFrom : 1
    const newSlotStart = samples[0] ? samples[0].slot + 1 : slotStart
    const newSamples = []
    await Promise.all(
      Object.values(req.body).map(async (sample, index) => {
        const slot = newSlotStart + index
        if (slot > rack.slotsNumber) {
          throw new Error('Rack is full!')
        }
        const group = await Group.findById(req.user.group)

        //convering slots into well positions
        //if sampleJet is on
        let wellPosition = undefined
        if (rack.sampleJet) {
          const rows = 'ABCDEFGH'
          const row = rows[Math.floor((slot - 1) / 12)]
          const col = ((slot - 1) % 12) + 1
          wellPosition = `${row}${col}`
        }

        const newSample = {
          ...sample,
          slot,
          wellPosition,
          user: {
            id: req.user._id,
            username: req.user.username,
            fullName: req.user.fullName,
            groupName: group.groupName,
            groupId: group._id
          },
          addedAt: new Date()
        }
        rack.samples.push(newSample)
        newSamples.push(newSample)
      })
    )

    await rack.save()
    res.send({
      rackId,
      data: newSamples.sort((a, b) => a.slot - b.slot),
      instrument: rack.instrument && rack.instrument.name
    })
  } catch (error) {
    if (error.message === 'Rack is full!') {
      res.status(406).send({ message: 'Rack is Full!', rackId })
    } else {
      console.log(error.message)
      res.status(500).send({ error: 'API error' })
    }
  }
}

export const deleteSample = async (req, res) => {
  const { rackId, slot } = req.params
  try {
    const rack = await Rack.findById(rackId).populate('group', 'groupName')
    if (!rack) {
      return res.status(404).send('Rack not found!')
    }
    const newSampleArr = rack.samples.filter(sample => sample.slot !== +slot)
    rack.samples = newSampleArr
    await rack.save()
    res.send({ rackId, slot })
  } catch (error) {
    console.log(error.message)
    res.status(500).send({ error: 'API error' })
  }
}

export const bookSamples = async (req, res) => {
  const submitter = getSubmitter()
  const { rackId, slots, closeQueue, rackPosition, night } = req.body
  const isNight = night === true

  try {
    const rack = await Rack.findById(rackId).populate('group', 'groupName')
    if (!rack) {
      return res.status(404).send('Rack not found!')
    }

    const instrId = rack.rackType === 'Group' ? req.body.instrId : rack.instrument.toString()

    const instrument = await Instrument.findById(instrId)
    if (!instrument) {
      return res.status(404).send('Instrument not found')
    }

    if (closeQueue && instrument.available === true) {
      instrument.available = false
      await instrument.save()
    }

    //Checking if experiments in slots going to be booked are available on the instrument
    const expListSet = new Set()
    rack.samples.forEach(sample => {
      if (slots.includes(sample.slot)) {
        sample.exps.forEach(exp => expListSet.add(exp))
      }
    })
    const expErrors = []
    await Promise.all(
      Array.from(expListSet).map(async exp => {
        const paramSet = await ParameterSet.findOne({ name: exp.paramSet })
        if (!paramSet.availableOn.includes(instrId)) {
          expErrors.push(exp)
        }
      })
    )
    if (expErrors.length !== 0) {
      const errorMessages = expErrors.map(exp => ({
        msg: `Experiment ${exp} is not available on instrument ${instrument.name}`
      }))
      return res.status(422).send({ errors: errorMessages })
    }

    //======================================================================================

    let availableHolders = []

    if (rack.rackType === 'Group') {
      availableHolders = submitter.findAvailableHolders(instrId, instrument.capacity, slots.length)

      if (availableHolders.length < slots.length) {
        return res
          .status(400)
          .json(`Instrument ${instrument.name} does not have enough available holders`)
      }
      // submitter.updateBookedHolders(instrId, availableHolders)
      //Cancelling bookedHolders from submitter  after 2 mins once they get registered in usedHolders from status table
      setTimeout(() => {
        availableHolders.forEach(holder => {
          submitter.cancelBookedHolder(instrId, holder)
        })
      }, 120000)
    } else if (rack.rackType === 'Instrument' && rack.sampleJet) {
      availableHolders = slots.map(slot => rackPosition * 100 + slot)
    } else {
      //Instrument rack without SampleJet - holders equal slots and must be checked for availability
      const holders = [...slots].sort((a, b) => a - b)
      const { usedHolders = [], bookedHolders = [] } = submitter.state.get(instrId) || {}
      const unavailableHoldersSet = new Set([...usedHolders, ...bookedHolders].map(Number))
      const unavailableHolders = holders.filter(holder => unavailableHoldersSet.has(+holder))

      if (unavailableHolders.length > 0) {
        return res
          .status(409)
          .json(
            `Holders ${unavailableHolders.join(', ')} on instrument ${instrument.name} are not available. Please reset the queue.`
          )
      }
      availableHolders = holders
    }

    const instrIds = await Instrument.find({}, '_id')
    const instrIndex = instrIds.map(i => i._id).findIndex(id => id.toString() === instrId)
    if (instrIndex === -1) {
      return res.status(404).send({ msg: 'Instrument not found' })
    }

    let holdersCount = 0
    const samplesToBook = []
    await Promise.all(
      rack.samples
        .sort((a, b) => a.slot - b.slot)
        .map(async sample => {
          //updating racks
          if (slots.includes(sample.slot)) {
            sample.instrument.name = instrument.name
            sample.instrument.id = instrument._id
            sample.status = 'Booked'
            sample.night = isNight
            sample.holder = availableHolders[holdersCount]
            sample.dataSetName =
              moment().format('YYMMDDHHmm') +
              '-' +
              instrIndex +
              '-' +
              sample.holder +
              '-' +
              sample.user.username
            holdersCount++
            //fitering samples and restructuring data object that we need to send to the client submitter
            const sampleObj = {
              userId: sample.user.id,
              group: sample.user.groupName,
              holder: sample.holder,
              sampleId: sample.dataSetName,
              solvent: sample.solvent,
              title: sample.title + ' [' + sample.tubeId + ']',
              night: isNight,
              experiments: sample.exps.map((exp, i) => ({
                expNo: 10 + i,
                paramSet: exp.paramSet,
                params: exp.params,
                expTitle: `${exp.paramSet} [${exp.params ? exp.params : ''}]`
              }))
            }
            samplesToBook.push(sampleObj)

            //creating an entry for exp history
            await Promise.all(
              sampleObj.experiments.map(async exp => {
                const expHistObj = {
                  expId: sampleObj.sampleId + '-' + exp.expNo,
                  instrument: {
                    name: instrument.name,
                    id: instrument._id
                  },
                  user: {
                    username: sample.user.username,
                    id: sample.user.id
                  },
                  group: {
                    name: sample.user.groupName,
                    id: sample.user.groupId
                  },
                  datasetName: sampleObj.sampleId,
                  holder: sampleObj.holder,
                  expNo: exp.expNo,
                  solvent: sampleObj.solvent,
                  parameterSet: exp.paramSet,
                  parameters: exp.params,
                  title: sampleObj.title,
                  night: isNight,
                  status: 'Booked',
                  batchSubmit: true
                }
                const experiment = new Experiment(expHistObj)

                await experiment.save()
              })
            )
          }
        })
    )
    const updatedRack = await rack.save()

    //Getting socketId from submitter state and sending data to spectrometer client
    const { socketId } = submitter.state.get(instrId)
    if (!socketId) {
      console.log('Error: Client disconnected')
      return res.status(503).send({ message: 'Client disconnected' })
    }
    getIO().to(socketId).emit('book', JSON.stringify(samplesToBook))

    res.send({
      rackId: updatedRack._id,
      samples: updatedRack.samples.filter(sample => slots.includes(sample.slot))
    })
  } catch (error) {
    console.log(error)
    res.status(500).send({ error: 'API error' })
  }
}

export const submitSamples = async (req, res) => {
  const { rackId, slots } = req.body
  const submitter = getSubmitter()

  try {
    const rack = await Rack.findById(rackId)
    if (!rack) {
      return res.status(404).send('Rack not found!')
    }

    //sanitizing data for submitting
    let submitDataObj = {}
    const updatedSamplesArr = [...rack.samples]
    rack.samples.forEach((sample, index) => {
      if (slots.includes(sample.slot)) {
        const instrId = sample.instrument.id.toString()
        if (Object.keys(submitDataObj).includes(instrId)) {
          submitDataObj[instrId].push(sample.holder)
        } else {
          submitDataObj[instrId] = [sample.holder]
        }
        updatedSamplesArr[index].status = 'Submitted'
      }
    })

    //sending submission data to client
    for (let instrId in submitDataObj) {
      const { socketId } = submitter.state.get(instrId)

      if (!socketId) {
        console.log('Error: Client disconnected')
        return res.status(503).send({ message: 'Client disconnected' })
      }

      getIO().to(socketId).emit('submit', JSON.stringify(submitDataObj[instrId]))
    }

    rack.samples = updatedSamplesArr
    const updatedRack = await rack.save()
    res.send({
      rackId: updatedRack._id,
      samples: updatedRack.samples.filter(sample => slots.includes(sample.slot))
    })
  } catch (error) {
    console.log(error)
    res.status(500).send({ error: 'API error' })
  }
}

export const resubmitSamples = async (req, res) => {
  const { rackId, slots } = req.body
  const submitter = getSubmitter()

  try {
    const rack = await Rack.findById(rackId)
    if (!rack) {
      return res.status(404).send('Rack not found!')
    }

    //grouping holders of the selected samples by instrument
    const holdersObj = {}
    const samplesToResubmit = []
    rack.samples.forEach(sample => {
      if (
        slots.includes(sample.slot) &&
        sample.instrument &&
        sample.instrument.id &&
        sample.holder
      ) {
        const instrId = sample.instrument.id.toString()
        if (Object.keys(holdersObj).includes(instrId)) {
          holdersObj[instrId].push(sample.holder)
        } else {
          holdersObj[instrId] = [sample.holder]
        }
        samplesToResubmit.push(sample)
      }
    })

    if (Object.keys(holdersObj).length === 0) {
      return res
        .status(422)
        .send({ errors: [{ msg: 'No booked holders found for the selected slots' }] })
    }

    //sending delete data to clients to free up the holders on the instruments
    for (let instrId in holdersObj) {
      const instrState = submitter.state.get(instrId)

      if (!instrState || !instrState.socketId) {
        console.log('Error: Client disconnected')
        return res.status(503).send({ message: 'Client disconnected' })
      }

      getIO().to(instrState.socketId).emit('delete', JSON.stringify(holdersObj[instrId]))
    }

    //index of instrument in the instrument collection is part of the dataset name
    const instrIds = await Instrument.find({}, '_id')

    //creating new experiment entries in history to replace the deleted ones
    //old entries are kept in history
    const respArr = []
    //data for book command is grouped by instrument and group
    //as the client writes one USER line per submission file
    const bookDataObj = {}
    for (const sample of samplesToResubmit) {
      const oldExps = await Experiment.find({ datasetName: sample.dataSetName }).sort({ expNo: 1 })
      if (oldExps.length === 0) {
        continue
      }

      const instrIndex = instrIds
        .map(i => i._id.toString())
        .findIndex(id => id === sample.instrument.id.toString())

      const newDataSetName =
        moment()
          .tz(process.env.TIMEZONE || 'Europe/London')
          .format('YYMMDDHHmm') +
        '-' +
        instrIndex +
        '-' +
        sample.holder +
        '-' +
        sample.user.username

      const newExps = []
      for (const oldExp of oldExps) {
        const { _id, createdAt, updatedAt, __v, ...expProps } = oldExp.toObject()
        const newExp = new Experiment({
          ...expProps,
          expId: newDataSetName + '-' + oldExp.expNo,
          datasetName: newDataSetName,
          status: 'Submitted'
        })
        await newExp.save()
        newExps.push(newExp)
      }

      //updating the rack sample with new dataset name, status
      //and _ids of the newly created experiments
      sample.dataSetName = newDataSetName
      sample.status = 'Submitted'
      sample.exps = sample.exps.map((exp, index) => ({
        paramSet: exp.paramSet,
        params: exp.params,
        expt: exp.expt,
        _id: newExps[index] ? newExps[index]._id : exp._id
      }))

      //sample data that the client needs to write the submission file
      //startTime is not included as resubmitted experiments run as soon as they get submitted
      const bookEntry = {
        group: sample.user.groupName,
        holder: sample.holder,
        sampleId: newDataSetName,
        solvent: sample.solvent,
        title: sample.title + ' [' + sample.tubeId + ']',
        night: newExps[0].night,
        priority: newExps[0].priority,
        //submit flag stops the client from adding NO_SUBMIT flag into the submission file
        submit: true,
        experiments: newExps.map(exp => ({
          expNo: exp.expNo,
          paramSet: exp.parameterSet,
          params: exp.parameters,
          expTitle: `${exp.parameterSet} [${exp.parameters ? exp.parameters : ''}]`
        }))
      }

      const bookKey = sample.instrument.id.toString() + '_' + sample.user.groupName
      if (Object.keys(bookDataObj).includes(bookKey)) {
        bookDataObj[bookKey].entries.push(bookEntry)
      } else {
        bookDataObj[bookKey] = {
          instrId: sample.instrument.id.toString(),
          entries: [bookEntry]
        }
      }

      respArr.push({
        holder: sample.holder,
        instrumentName: sample.instrument.name,
        dataSetName: newDataSetName,
        status: sample.status
      })
    }

    await rack.save()

    //book command is delayed to avoid racing condition with the delete command
    setTimeout(() => {
      try {
        for (let key in bookDataObj) {
          const { instrId, entries } = bookDataObj[key]
          const instrState = submitter.state.get(instrId)

          if (!instrState || !instrState.socketId) {
            console.log('Error: Client disconnected')
            continue
          }

          getIO().to(instrState.socketId).emit('book', JSON.stringify(entries))
        }
      } catch (error) {
        console.log(error)
      }
    }, BOOK_DELAY)

    res.status(200).json(respArr)
  } catch (error) {
    console.log(error)
    res.status(500).send({ error: 'API error' })
  }
}

export const cancelBookedSamples = async (req, res) => {
  const { rackId, slots } = req.body
  const submitter = getSubmitter()

  try {
    const rack = await Rack.findById(rackId)
    if (!rack) {
      return res.status(404).send('Rack not found!')
    }

    //sanitizing data for sending to clients
    let submitDataObj = {}
    const updatedSamplesArr = [...rack.samples]
    await Promise.all(
      rack.samples.map(async (sample, index) => {
        if (slots.includes(sample.slot)) {
          const instrId = sample.instrument.id.toString()
          if (Object.keys(submitDataObj).includes(instrId)) {
            submitDataObj[instrId].push(sample.holder)
          } else {
            submitDataObj[instrId] = [sample.holder]
          }
          updatedSamplesArr[index].status = undefined
          updatedSamplesArr[index].instrument = undefined
          updatedSamplesArr[index].holder = undefined
          updatedSamplesArr[index].night = undefined
          await Experiment.deleteOne({ datasetName: sample.dataSetName }) //deleting booked experiments from history
        }
      })
    )

    //sending delete data to client
    for (let instrId in submitDataObj) {
      const { socketId } = submitter.state.get(instrId)

      if (!socketId) {
        console.log('Error: Client disconnected')
        return res.status(503).send({ message: 'Client disconnected' })
      }

      getIO().to(socketId).emit('delete', JSON.stringify(submitDataObj[instrId]))
    }

    rack.samples = updatedSamplesArr
    const updatedRack = await rack.save()
    res.send({
      rackId: updatedRack._id,
      samples: updatedRack.samples.filter(sample => slots.includes(sample.slot))
    })
  } catch (error) {
    console.log(error)
    res.status(500).send({ error: 'API error' })
  }
}

export async function editSample(req, res) {
  try {
    const { rackId } = req.params

    const { slot, title, solvent, exps, expTime, tubeId } = req.body
    const rack = await Rack.findById(rackId)
    if (!rack) {
      return res.status(404).send({ message: 'Rack not found' })
    }
    if (rack.private && !canViewPrivateRack(rack, req.user)) {
      return res.status(403).send({ message: 'Access denied' })
    }

    const newSamples = [...rack.samples]
    const index = newSamples.findIndex(sample => sample.slot === +slot)
    newSamples[index] = { ...newSamples[index], title, solvent, exps, expTime, tubeId }
    rack.samples = newSamples
    await rack.save()
    res.status(200).json(rack)
  } catch (error) {
    console.log(error)
    res.sendStatus(500)
  }
}
